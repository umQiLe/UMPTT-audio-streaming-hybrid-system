const express = require('express');
const WebSocketService = require('./services/websocket');

// Keep the HTTP and socket role policies in one place. Session IDs identify
// records, but never by themselves authorize access to the class roster.
function createSessionApi({ stats, reports, verifyUser, systemInfo }) {
  const router = express.Router();

  const identify = async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    const bearer = /^Bearer ([^\s]+)$/i.exec(req.get('authorization') || '');
    if (!bearer) return res.status(401).json({ error: 'Sign in required' });

    let user;
    try {
      user = await verifyUser(bearer[1]);
    } catch (error) {
      if (error?.code === 'ACCOUNT_NOT_ALLOWED') return res.status(403).json({ error: 'Account not allowed' });
      return res.status(401).json({ error: 'Sign in required' });
    }
    const role = WebSocketService.roleOf(user);
    if (!user?.uid || !role) return res.status(403).json({ error: 'Account not allowed' });
    res.locals.role = role;
    res.locals.uid = user.uid;
    next();
  };

  // A verified account can ask about its own access before the interface
  // mounts. This never returns the lecturer list or any other person's role.
  router.get('/classroom/access', identify, (_req, res) => res.json({ role: res.locals.role }));

  const lecturerOnly = [identify, (_req, res, next) => {
    if (res.locals.role !== 'lecturer') return res.status(403).json({ error: 'Lecturer access required' });
    res.locals.lecturerId = res.locals.uid;
    next();
  }];

  router.get('/system/info', lecturerOnly, async (_req, res) => {
    res.json(await systemInfo());
  });

  function ownedSession(req, res, next) {
    const id = req.params.sessionId === 'current' ? stats.currentSessionId : req.params.sessionId;
    if (!id || stats.getSessionOwner(id) !== res.locals.lecturerId) {
      return res.status(404).json({ error: 'No matching session' });
    }
    const data = stats.getSessionStats(id);
    if (!data) return res.status(404).json({ error: 'No matching session' });
    res.locals.stats = data;
    next();
  }

  router.get('/session/:sessionId/stats', lecturerOnly, ownedSession, (_req, res) => {
    res.json(res.locals.stats);
  });
  router.get('/session/:sessionId/report', lecturerOnly, ownedSession, (_req, res) => {
    reports.generateReport(res.locals.stats, res);
  });

  router.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    res.status(500).json({ error: 'Could not prepare classroom data' });
  });

  return router;
}

module.exports = createSessionApi;
