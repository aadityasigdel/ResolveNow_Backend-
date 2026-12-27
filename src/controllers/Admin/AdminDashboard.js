const pool = require("../../db");

// get admin dashboard data
const adminData = async () => {
    const query = `
        WITH current_month_complaints AS (
            SELECT COUNT(*) AS count
            FROM complaint
            WHERE DATE_TRUNC('month', submission_date) = DATE_TRUNC('month', CURRENT_DATE)
        ),
        previous_month_complaints AS (
            SELECT COUNT(*) AS count
            FROM complaint
            WHERE DATE_TRUNC('month', submission_date) =
                  DATE_TRUNC('month', CURRENT_DATE - INTERVAL '1 month')
        ),
        current_month_users AS (
            SELECT COUNT(*) AS count
            FROM users
            WHERE DATE_TRUNC('month', created_at) = DATE_TRUNC('month', CURRENT_DATE)
        ),
        previous_month_users AS (
            SELECT COUNT(*) AS count
            FROM users
            WHERE DATE_TRUNC('month', created_at) =
                  DATE_TRUNC('month', CURRENT_DATE - INTERVAL '1 month')
        ),
        daily_complaints AS (
            SELECT COUNT(*) AS count
            FROM complaint
            WHERE DATE(submission_date) = CURRENT_DATE
        ),
        resolved_issues AS (
            SELECT COUNT(*) AS count
            FROM complaint
            WHERE status = 'Resolved'
        ),
        pending_reports AS (
            SELECT COUNT(*) AS count
            FROM complaint_report
            WHERE report_status = 'Pending'
        ),
        total_votes AS (
            SELECT COUNT(*) AS count
            FROM vote
        ),
   
        weekly_complaints_trend AS (
            SELECT 
                DATE(submission_date) as date,
                COUNT(*) as count
            FROM complaint
            WHERE submission_date >= CURRENT_DATE - INTERVAL '7 days'
            GROUP BY DATE(submission_date)
            ORDER BY date
        ),
 
        weekly_users_trend AS (
            SELECT 
                DATE(created_at) as date,
                COUNT(*) as count
            FROM users
            WHERE created_at >= CURRENT_DATE - INTERVAL '7 days'
            GROUP BY DATE(created_at)
            ORDER BY date
        ),
       
        resolution_trend AS (
            SELECT 
                DATE(resolution_date) as date,
                COUNT(*) as count
            FROM complaint
            WHERE status = 'Resolved' 
                AND resolution_date >= CURRENT_DATE - INTERVAL '7 days'
            GROUP BY DATE(resolution_date)
            ORDER BY date
        )
        SELECT
            cmc.count AS monthly_complaints,
            pmc.count AS prev_month_complaints,
            cmu.count AS monthly_users,
            pmu.count AS prev_month_users,
            dc.count AS daily_complaints,
            ri.count AS resolved_issues,
            pr.count AS pending_reports,
            tv.count AS total_votes,
            (
                SELECT json_agg(json_build_object('date', date, 'count', count))
                FROM weekly_complaints_trend
            ) AS complaints_trend,
            (
                SELECT json_agg(json_build_object('date', date, 'count', count))
                FROM weekly_users_trend
            ) AS users_trend,
            (
                SELECT json_agg(json_build_object('date', date, 'count', count))
                FROM resolution_trend
            ) AS resolution_trend
        FROM current_month_complaints cmc,
             previous_month_complaints pmc,
             current_month_users cmu,
             previous_month_users pmu,
             daily_complaints dc,
             resolved_issues ri,
             pending_reports pr,
             total_votes tv;
    `;

    const { rows } = await pool.query(query);
    const result = rows[0];

    const notificationsQuery = `
        SELECT 
            n.notification_id as id,
            n.type,
            n.message as description,
            n.created_at as time,
            u.name as user_name
        FROM notification n
        LEFT JOIN users u ON n.user_id = u.user_id
        ORDER BY n.created_at DESC
        LIMIT 5
    `;
    const notificationsResult = await pool.query(notificationsQuery);

    const recentNotifications = notificationsResult.rows.map(n => {
        const diffMs = new Date() - new Date(n.time);
        const diffMins = Math.floor(diffMs / 60000);
        const diffHours = Math.floor(diffMins / 60);
        const diffDays = Math.floor(diffHours / 24);

        let formattedTime = "Just now";
        if (diffMins >= 1 && diffMins < 60) formattedTime = `${diffMins}m ago`;
        else if (diffHours >= 1 && diffHours < 24) formattedTime = `${diffHours}h ago`;
        else if (diffDays >= 1) formattedTime = `${diffDays}d ago`;

        return {
            id: n.id,
            title: n.type.replace(/_/g, " ").toUpperCase(),
            description: n.description,
            userName: n.user_name || "Unknown User",
            time: formattedTime,
            type: "info"
        };
    });

    const calculateChange = (current, previous) => {
        const curr = Number(current);
        const prev = Number(previous);

        if (prev === 0) {
            return curr === 0 ? 0 : 100;
        }

        return Number((((curr - prev) / prev) * 100).toFixed(1));
    };


    const extractTrendValues = (trendData) => {
        if (!trendData) return [];
        return trendData.map(item => item.count);
    };

    return {
        stats: {
            monthlyComplaints: {
                value: parseInt(result.monthly_complaints),
                change: calculateChange(
                    result.monthly_complaints,
                    result.prev_month_complaints
                ),
                trend: extractTrendValues(result.complaints_trend),
            },
            monthlyUsers: {
                value: parseInt(result.monthly_users),
                change: calculateChange(
                    result.monthly_users,
                    result.prev_month_users
                ),
                trend: extractTrendValues(result.users_trend),
            },
            dailyComplaints: {
                value: parseInt(result.daily_complaints),
                trend: extractTrendValues(result.complaints_trend).slice(-1),
            },
            resolvedIssues: {
                value: parseInt(result.resolved_issues),
                trend: extractTrendValues(result.resolution_trend),
            },
            pendingReports: parseInt(result.pending_reports),
            totalVotes: parseInt(result.total_votes),
        },
        recentNotifications
    };
};

// get admin log
const getAdminLogs = async (page = 1, limit = 20) => {
    const offset = (page - 1) * limit;

    const query = `
        SELECT 
            al.log_id,
            al.admin_id,
            al.action,
            al.details,
            al.created_at,
            COALESCE(u.name, 'Unknown Admin') as admin_name,
            COALESCE(u.email, 'N/A') as admin_email
        FROM admin_log al
        LEFT JOIN users u ON al.admin_id = u.user_id
        ORDER BY al.created_at DESC
        LIMIT $1 OFFSET $2
    `;

    const countQuery = `
        SELECT COUNT(*)
        FROM admin_log al
        LEFT JOIN users u ON al.admin_id = u.user_id
    `;

    const { rows: logs } = await pool.query(query, [limit, offset]);
    const { rows: countResult } = await pool.query(countQuery);

    return {
        logs,
        total: parseInt(countResult[0].count, 10),
    };
};

module.exports = { adminData, getAdminLogs };
