vi.mock('../../src/db', () => ({ connect: () => Promise.reject(new Error('mock not configured')) }));
const pool = require('../../src/db');
const {
  TRANSITIONS,
  InvalidComplaintTransitionError,
  transitionComplaint,
} = require('../../src/services/complaintLifecycle');

pool.connect = vi.fn();

describe('complaint lifecycle service', () => {
  let client;

  beforeEach(() => {
    client = {
      query: vi.fn(),
      release: vi.fn(),
    };
    pool.connect.mockResolvedValue(client);
  });

  it('defines the flagship lifecycle transitions', () => {
    expect(TRANSITIONS.Submitted.has('Under Review')).toBe(true);
    expect(TRANSITIONS['Under Review'].has('Assigned')).toBe(true);
    expect(TRANSITIONS.Assigned.has('In Progress')).toBe(true);
    expect(TRANSITIONS['In Progress'].has('Resolved')).toBe(true);
    expect(TRANSITIONS.Resolved.has('Reopened')).toBe(true);
  });

  it('updates the complaint and records status history atomically', async () => {
    client.query
      .mockResolvedValueOnce(undefined) // BEGIN
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ complaint_id: 7, status: 'Assigned' }] })
      .mockResolvedValueOnce({ rows: [{ complaint_id: 7, status: 'In Progress' }] })
      .mockResolvedValueOnce({ rowCount: 1 }) // history
      .mockResolvedValueOnce({ rowCount: 1 }) // outbox
      .mockResolvedValueOnce(undefined); // COMMIT

    const result = await transitionComplaint({
      complaintId: 7,
      toStatus: 'In Progress',
      actorId: 12,
      reason: 'Work accepted by staff',
    });

    expect(result.status).toBe('In Progress');
    expect(client.query.mock.calls[0][0]).toBe('BEGIN');
    expect(client.query.mock.calls[3][0]).toContain('INSERT INTO complaint_status_history');
    expect(client.query.mock.calls[4][0]).toContain('INSERT INTO notification_outbox');
    expect(client.query.mock.calls[5][0]).toBe('COMMIT');
    expect(client.release).toHaveBeenCalledOnce();
  });

  it('rejects invalid transitions and rolls back', async () => {
    client.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ complaint_id: 7, status: 'Submitted' }] })
      .mockResolvedValueOnce(undefined); // ROLLBACK

    await expect(transitionComplaint({
      complaintId: 7,
      toStatus: 'Resolved',
      actorId: 12,
    })).rejects.toBeInstanceOf(InvalidComplaintTransitionError);

    expect(client.query.mock.calls[2][0]).toBe('ROLLBACK');
  });

  it('rolls back when the complaint does not exist', async () => {
    client.query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce(undefined);

    await expect(transitionComplaint({
      complaintId: 999,
      toStatus: 'Under Review',
      actorId: 12,
    })).rejects.toMatchObject({ code: 'COMPLAINT_NOT_FOUND' });

    expect(client.query.mock.calls[2][0]).toBe('ROLLBACK');
  });
});
