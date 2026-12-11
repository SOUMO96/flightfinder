import { handle } from '../lib/handlers.js';

// Vercel serverless function for /api/status
export default function handler(req, res) {
  return handle('status', req, res);
}
