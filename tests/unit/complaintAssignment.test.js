vi.mock('../../src/db', () => ({ connect: () => Promise.reject(new Error('mock not configured')) }));

const pool = require('../../src/db');
const { assignComplaint } = require('../../src/services/complaintAssignment');

describe('complaint assignment service', () => {
  let client;

  beforeEach(() => {
    client = { query: vi.fn(), release: vi.fn() };
    pool.connect = vi.fn().mockResolvedValue(client);
  });

  it('assigns a complaint, moves it to Assigned, and queues a notification', async () => {
    client.query
      .mockResolvedValueOnce(undefined) // BEGIN
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ complaint_id: 7, status: 'Under Review' }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ user_id: 20, role: 'organization', is_active: true, is_blocked: false }] })
      .mockResolvedValueOnce({ rowCount: 1 }) // close previous assignment
      .mockResolvedValueOnce({ rows: [{ assignment_id: 1, complaint_id: 7, assigned_to: 20 }] })
      .mockResolvedValueOnce({ rowCount: 1 }) // complaint update
      .mockResolvedValueOnce({ rowCount: 1 }) // history
      .mockResolvedValueOnce({ rowCount: 1 }) // outbox
      .mockResolvedValueOnce(undefined); // COMMIT

    const assignment = await assignComplaint({ complaintId: 7, assigneeId: 20, assignedBy: 1 });

    expect(assignment.assigned_to).toBe(20);
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO complaint_assignment'))).toBe(true);
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO notification_outbox'))).toBe(true);
    expect(client.query.mock.calls.at(-1)[0]).toBe('COMMIT');
  });

  it('rejects inactive or blocked assignees and rolls back', async () => {
    client.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ complaint_id: 7, status: 'Submitted' }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ user_id: 20, role: 'organization', is_active: false, is_blocked: false }] })
      .mockResolvedValueOnce(undefined);

    await expect(assignComplaint({ complaintId: 7, assigneeId: 20, assignedBy: 1 }))
      .rejects.toMatchObject({ code: 'INVALID_ASSIGNEE' });
    expect(client.query.mock.calls.at(-1)[0]).toBe('ROLLBACK');
  });

  it('rejects a missing complaint without creating an assignment', async () => {
    client.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce(undefined);

    await expect(assignComplaint({ complaintId: 999, assigneeId: 20, assignedBy: 1 }))
      .rejects.toMatchObject({ code: 'COMPLAINT_NOT_FOUND' });
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO complaint_assignment'))).toBe(false);
  });
});
