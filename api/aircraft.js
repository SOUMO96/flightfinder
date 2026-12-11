import { handle } from '../lib/handlers.js';

// Vercel serverless function for /api/aircraft
export default function handler(req, res) {
  return handle('aircraft', req, res);
}
