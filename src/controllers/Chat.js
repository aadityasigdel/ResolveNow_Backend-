const pool = require("../db");

//create or get previous conversation
const createConversation = async (user1Id, user2Id) => {
    const checkQuery = `
        SELECT conversation_id AS id FROM conversations 
        WHERE (user1_id = $1 AND user2_id = $2) OR (user1_id = $2 AND user2_id = $1)
    `;
    const existingConv = await pool.query(checkQuery, [user1Id, user2Id]);

    if (existingConv.rows.length > 0) {
        return existingConv.rows[0];
    }

    try {
        const newConv = await pool.query(
            `INSERT INTO conversations (user1_id, user2_id) 
             VALUES ($1, $2) RETURNING conversation_id AS id`,
            [user1Id, user2Id]
        );
        return newConv.rows[0];
    } catch (err) {
        const retryConv = await pool.query(checkQuery, [user1Id, user2Id]);
        if (retryConv.rows.length > 0) return retryConv.rows[0];
        throw err;
    }
};

// Get conversations
const getConversations = async (userId) => {
    const result = await pool.query(
        `
        WITH LastMessages AS (
            SELECT DISTINCT ON (conversation_id)
                conversation_id,
                content AS last_message,
                created_at AS last_message_date
            FROM messages
            ORDER BY conversation_id, created_at DESC
        )
        SELECT c.conversation_id AS id,
               c.created_at,
               lm.last_message AS "lastMessage",
               COALESCE(lm.last_message_date, c.created_at) AS sort_date,
               json_agg(
                   json_build_object(
                       'id', u.user_id,
                       'name', u.name
                   )
               ) AS participants
        FROM conversations c
        JOIN users u ON u.user_id IN (c.user1_id, c.user2_id)
        LEFT JOIN LastMessages lm ON lm.conversation_id = c.conversation_id
        WHERE c.user1_id = $1 OR c.user2_id = $1
        GROUP BY c.conversation_id, c.created_at, lm.last_message, lm.last_message_date
        ORDER BY sort_date DESC
        `,
        [userId]
    );
    return result.rows;
};

// Get Messages
const getMessages = async (conversationId) => {
    const result = await pool.query(
        `
        SELECT * FROM (
            SELECT m.message_id AS id,
                   m.content,
                   m.message_type AS type,
                   m.sender_id,
                   m.created_at,
                   m.image_data
            FROM messages m
            WHERE m.conversation_id = $1
            ORDER BY m.created_at DESC
            LIMIT 200
        ) sub
        ORDER BY sub.created_at ASC
        `,
        [conversationId]
    );


    const messages = result.rows.map(msg => {
        if (msg.image_data) {
            msg.image_data = `data:image/png;base64,${msg.image_data.toString('base64')}`;
        }
        return msg;
    });

    return messages;
};


const sendMessage = async ({ conversationId, senderId, content, type, imageData }, req) => {
    const result = await pool.query(
        `
        INSERT INTO messages (conversation_id, sender_id, message_type, content, image_data)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING *
        `,
        [conversationId, senderId, type, content, imageData]
    );

    const message = result.rows[0];


    if (message.image_data) {
        message.image_data = `data:image/png;base64,${message.image_data.toString('base64')}`;
    }

    const io = req.app.get("io");
    if (io) {
        io.to(`conversation_${conversationId}`).emit("new-message", message);
    }

    return message;
};

const getOrganizations = async () => {
    try {
        const result = await pool.query(
            "SELECT user_id, name, email FROM users WHERE role = 'organization' AND organization_verification_status = 'verified' AND is_active = TRUE AND is_blocked = FALSE ORDER BY name ASC"
        );
        return result.rows;
    } catch (error) {
        console.error("GetOrganizations error:", error);
        throw error;
    }
};
module.exports = {
    createConversation,
    getConversations,
    getMessages,
    sendMessage,
    getOrganizations,
};
