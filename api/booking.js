import { handle } from '../lib/handlers.js';

// Vercel serverless function for /api/booking
export default function handler(req, res) {
  return handle('booking', req, res);
}
