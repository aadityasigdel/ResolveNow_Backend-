const cron = require('node-cron');
const pool = require('../db');
const { processNotificationOutbox } = require('./notificationOutboxWorker');

const processSlaEscalations = async () => {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const overdue = await client.query(
            `UPDATE complaint c
             SET sla_escalated_at = NOW()
             WHERE c.sla_due_at IS NOT NULL
               AND c.sla_due_at < NOW()
               AND c.sla_escalated_at IS NULL
               AND c.status NOT IN ('Resolved', 'Declined')
             RETURNING c.complaint_id, c.user_id, c.current_assignee_id, c.title, c.priority`
        );

        for (const complaint of overdue.rows) {
            const recipient = complaint.current_assignee_id || complaint.user_id;
            const message = `SLA escalation: complaint #${complaint.complaint_id} (${complaint.priority}) is overdue`;
            await client.query(
                `INSERT INTO notification_outbox
                 (event_type, aggregate_type, aggregate_id, recipient_user_id, payload)
                 VALUES ('SLA_ESCALATED', 'complaint', $1, $2, $3::jsonb)`,
                [complaint.complaint_id, recipient, JSON.stringify({ priority: complaint.priority, title: complaint.title, message })]
            );
        }
        await client.query('COMMIT');
        return overdue.rowCount;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
};

const startHighUrgencyReminders = () => {
    cron.schedule('* * * * *', async () => {
        try {
            await processNotificationOutbox(50);
        } catch (error) {
            console.error('Notification outbox worker failed:', error.message);
        }
    });

    cron.schedule('*/15 * * * *', async () => {
        try {
            await processSlaEscalations();
        } catch (error) {
            console.error('SLA escalation worker failed:', error.message);
        }
    });

    cron.schedule('0 8 * * *', async () => {
        const client = await pool.connect();

        try {
            await client.query("BEGIN");

            const query = `
                SELECT 
                    cr.organization_id, 
                    cr.complaint_id, 
                    c.title,
                    c.status,
                    (CURRENT_DATE - CAST(cr.created_at AS DATE)) as days_elapsed
                FROM complaint_report cr
                JOIN complaint c ON cr.complaint_id = c.complaint_id
                WHERE c.priority = 'High'
                AND cr.report_status = 'Pending'
                AND c.status != 'Neglected'
                AND c.status != 'Resolved'
                AND c.status != 'Declined'
                AND (CURRENT_DATE - CAST(cr.created_at AS DATE)) >= 2
            `;

            const { rows: alerts } = await pool.query(query);

            if (alerts.length === 0) {
                await client.query("COMMIT");
                return;
            }

            for (const alert of alerts) {
                const message = `Reminder: High priority complaint "${alert.title}" is pending. Please review it immediately.`;

                await client.query(
                    `INSERT INTO notification (user_id, complaint_id, type, message, is_read)
                     VALUES ($1, $2, 'high_urgency_reminder', $3, false)`,
                    [alert.organization_id, alert.complaint_id, message]
                );

                if (alert.days_elapsed >= 2) {
                    await client.query(
                        `UPDATE complaint 
                         SET status = 'Neglected'
                         WHERE complaint_id = $1
                         AND status != 'Resolved'
                         AND status != 'Declined'`,
                        [alert.complaint_id]
                    );

                    const neglectMessage = `ALERT: Your complaint "${alert.title}" has been marked as NEGLECTED due to extended lack of response from the organization.`;
                    
                    const userResult = await client.query(
                        `SELECT user_id FROM complaint WHERE complaint_id = $1`,
                        [alert.complaint_id]
                    );

                    if (userResult.rows.length > 0) {
                        await client.query(
                            `INSERT INTO notification (user_id, complaint_id, type, message, is_read)
                             VALUES ($1, $2, 'complaint_neglected', $3, false)`,
                            [userResult.rows[0].user_id, alert.complaint_id, neglectMessage]
                        );
                    }
                }
            }

            await client.query("COMMIT");

        } catch (error) {
            await client.query("ROLLBACK");
        } finally {
            client.release();
        }
    });
};

module.exports = { startHighUrgencyReminders, processSlaEscalations };
