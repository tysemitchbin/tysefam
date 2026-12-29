/* ════════════════════════════════════════════════════════════════
   HABITS: what the iPhone habit widget talks to.

     POST habits/link    → { token, code }   a new widget asks to be linked. `code` is shown on the
                                             widget and entered on the Habits page by a signed-in person.
     GET  habits/widget  → { linked, habits } the linked person's habits and their last 35 days
     POST habits/mark    { habit, date, done, at }  tick or untick one day → same answer as above

   verify_jwt is OFF because a widget has no family sign-in. It sends its own secret in the
   `x-widget` header instead; only a hash of it is stored (supabase/habits.sql), it only works after
   a family member has entered the code, and it only reaches that person's habits.
═════════════════════════════════════════════════════════════════ */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
const hash = async (text: string) =>
  hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));

async function run(name: string, args: Record<string, unknown>) {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}

Deno.serve(async (req) => {
  const route = req.method + ' ' + new URL(req.url).pathname.split('/').pop();
  const token = req.headers.get('x-widget') || '';
  try {
    if (route === 'POST link') {
      const fresh = hex(crypto.getRandomValues(new Uint8Array(32)));
      const code = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
      await run('habit_widget_start', { p_hash: await hash(fresh), p_code: code });
      return json({ token: fresh, code });
    }
    if (route === 'GET widget') {
      return json(token ? await run('habit_widget_read', { p_hash: await hash(token) }) : { linked: false, waiting: false });
    }
    if (route === 'POST mark') {
      const b = await req.json().catch(() => ({}));
      if (!token || typeof b.habit !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(b.date) || typeof b.done !== 'boolean') {
        return json({ error: 'Something is missing.' }, 400);
      }
      return json(await run('habit_widget_mark', {
        p_hash: await hash(token), p_habit: b.habit, p_date: b.date, p_done: b.done, p_at: Math.round(Number(b.at) || 0),
      }));
    }
    return json({ error: 'Not found' }, 404);
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
