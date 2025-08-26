const fastify = require('fastify')({ logger: true });
const db = require('./db');

// A sample GET route to fetch all users (already exists)
fastify.get('/users', async () => {
  const res = await db.query('SELECT * FROM users');
  return res.rows;
});

// NEW: Hello World test route
fastify.get('/hello', async () => {
  return { message: 'My change' };
});

// Create a new user
fastify.post('/users', async (request, reply) => {
  const { username } = request.body;

  if (!username) {
    return reply.status(400).send({ error: 'Username is required' });
  }

  try {
    const res = await db.query(
      'INSERT INTO users(username) VALUES($1) RETURNING id, username',
      [username]
    );
    return res.rows[0];
  } catch (err) {
    console.error(err);
    return reply.status(500).send({ error: 'Database error' });
  }
});

// Fetch user info + total area
fastify.get('/users/:id', async (request, reply) => {
  const userId = request.params.id;

  try {
    // Fetch user info
    const userRes = await db.query('SELECT id, username FROM users WHERE id = $1', [userId]);
    if (userRes.rows.length === 0) {
      return reply.status(404).send({ error: 'User not found' });
    }

    // Calculate total area claimed by user
    const areaRes = await db.query(
      'SELECT SUM(ST_Area(geom::geography)) as total_area FROM territories WHERE owner_id = $1',
      [userId]
    );

    return {
      id: userRes.rows[0].id,
      username: userRes.rows[0].username,
      total_area: areaRes.rows[0].total_area || 0
    };
  } catch (err) {
    console.error(err);
    return reply.status(500).send({ error: 'Database error' });
  }
});

// Claim a new territory
fastify.post('/territories', async (request, reply) => {
  const { user_id, polygon, color } = request.body;

  if (!user_id || !polygon || polygon.length < 3) {
    return reply.status(400).send({ error: 'Invalid request' });
  }

  try {
    // Convert array of [lat, lon] to WKT POLYGON string
    const wktPolygon = `POLYGON((${polygon.map(p => `${p[1]} ${p[0]}`).join(', ')}))`;

    const res = await db.query(
      'INSERT INTO territories(owner_id, geom, color) VALUES($1, ST_GeomFromText($2, 4326), $3) RETURNING id',
      [user_id, wktPolygon, color || '#FF0000']
    );

    return { territory_id: res.rows[0].id, status: 'claimed' };
  } catch (err) {
    console.error(err);
    return reply.status(500).send({ error: 'Database error' });
  }
});

// Fetch territories inside a bounding box
fastify.get('/territories', async (request, reply) => {
  const { lat1, lon1, lat2, lon2 } = request.query;

  if (!lat1 || !lon1 || !lat2 || !lon2) {
    return reply.status(400).send({ error: 'Bounding box required' });
  }

  try {
    const res = await db.query(
      `SELECT id, owner_id, ST_AsGeoJSON(geom) as polygon, color, claimed_at
       FROM territories
       WHERE geom && ST_MakeEnvelope($1, $2, $3, $4, 4326)`,
      [lon1, lat1, lon2, lat2]
    );

    return res.rows;
  } catch (err) {
    console.error(err);
    return reply.status(500).send({ error: 'Database error' });
  }
});

// GET /leaderboard — top users by total area
fastify.get('/leaderboard', async (request, reply) => {
  try {
    const res = await db.query(`
      SELECT u.id, u.username, COALESCE(SUM(ST_Area(t.geom::geography)),0) AS total_area
      FROM users u
      LEFT JOIN territories t ON t.owner_id = u.id
      GROUP BY u.id
      ORDER BY total_area DESC
      LIMIT 10
    `);

    return res.rows;
  } catch (err) {
    console.error(err);
    return reply.status(500).send({ error: 'Database error' });
  }
});


// Start server
const start = async () => {
  try {
    await fastify.listen({ port: 3000, host: '0.0.0.0' }); // Important for mobile
    fastify.log.info(`Server running at http://localhost:3000`);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
};

start();
