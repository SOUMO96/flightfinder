import { handle } from '../lib/handlers.js';

// Vercel serverless function for /api/returns
export default function handler(req, res) {
  return handle('returns', req, res);
}
