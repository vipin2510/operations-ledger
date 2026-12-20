// Tells the page whether a Google login gate is configured (and the public client id).
// The client id is public; the secret and allow-list stay server-side.
export const config = { maxDuration: 10 };

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  res.status(200).json({ clientId: clientId || null, enabled: !!clientId });
}
