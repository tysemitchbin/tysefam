// Tyse Fam: the Finances page's server side (tools/finances/).
// Each person's YNAB token is saved in `ynab_connections` (see supabase/finances.sql), which only
// this function can read. It never goes to the browser, and people only ever get their OWN budget.
//
// This function only READS from YNAB (every call to YNAB is a GET), and saves none of the money
// data: it is passed straight on to the page.
//
// Routes (all under /functions/v1/ynab/), signed-in family members only:
//   GET  status            { connected }
//   GET  data?plan=<id>    everything in one budget (no plan = the one looked at last)
//   POST connect           { token }  check the token works, then save it
//   POST disconnect        {}         forget the token

import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

// The signed-in person, but only if they're on the family guest list.
async function familyMember(req: Request) {
  const jwt = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!jwt) return null;
  const { data, error } = await db.auth.getUser(jwt);
  if (error || !data.user?.email) return null;
  const { data: row } = await db.from('allowed_emails').select('email')
    .eq('email', data.user.email.toLowerCase()).maybeSingle();
  return row ? data.user : null;
}

/* ───────── talking to YNAB ───────── */
class Friendly extends Error { constructor(message: string, public status = 400) { super(message); } }

async function ynab(token: string, path: string) {
  const res = await fetch('https://api.ynab.com/v1' + path, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(90_000),
  });
  if (res.ok) return (await res.json()).data;
  if (res.status === 401) throw new Friendly('YNAB didn’t accept the token. It may have been deleted: make a new one and connect again.');
  if (res.status === 403) throw new Friendly('YNAB refused: check that your YNAB subscription is active.');
  if (res.status === 404) throw new Friendly('YNAB can’t find that budget.', 404);
  if (res.status === 429) throw new Friendly('Too many requests to YNAB this hour. Try again in a little while.', 429);
  throw new Friendly(`YNAB answered with an error (${res.status}). Try again in a minute.`, 502);
}

type Row = Record<string, unknown>;
// Keep only these fields of every item that isn't deleted (YNAB's answer is several times bigger than needed).
const keep = (list: unknown, fields: string[]) => ((list || []) as Row[]).filter(x => !x.deleted)
  .map(x => Object.fromEntries(fields.filter(f => x[f] !== undefined && x[f] !== null && x[f] !== '').map(f => [f, x[f]])));

function slim(p: Row) {
  return {
    id: p.id, name: p.name, currency_format: p.currency_format, last_modified_on: p.last_modified_on,
    accounts: keep(p.accounts, ['id', 'name', 'type', 'on_budget', 'closed', 'balance', 'cleared_balance', 'uncleared_balance',
      'last_reconciled_at', 'direct_import_linked', 'direct_import_in_error', 'debt_interest_rates', 'debt_minimum_payments']),
    payees: keep(p.payees, ['id', 'name']),
    category_groups: keep(p.category_groups, ['id', 'name', 'hidden', 'internal']),
    categories: keep(p.categories, ['id', 'category_group_id', 'name', 'hidden', 'internal', 'budgeted', 'activity', 'balance',
      'goal_type', 'goal_target', 'goal_target_date', 'goal_percentage_complete', 'goal_under_funded', 'goal_overall_left']),
    months: ((p.months || []) as Row[]).filter(m => !m.deleted).map(m => ({
      month: m.month, income: m.income, budgeted: m.budgeted, activity: m.activity, to_be_budgeted: m.to_be_budgeted,
      age_of_money: m.age_of_money, categories: keep(m.categories, ['id', 'budgeted', 'activity', 'balance']),
    })),
    transactions: keep(p.transactions, ['id', 'date', 'amount', 'memo', 'cleared', 'approved', 'flag_color', 'account_id',
      'payee_id', 'category_id', 'transfer_account_id']),
    subtransactions: keep(p.subtransactions, ['id', 'transaction_id', 'amount', 'memo', 'payee_id', 'category_id', 'transfer_account_id']),
    scheduled_transactions: keep(p.scheduled_transactions, ['id', 'date_first', 'date_next', 'frequency', 'amount', 'memo',
      'account_id', 'payee_id', 'category_id', 'transfer_account_id']),
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = new URL(req.url);
  const parts = url.pathname.split('/').filter(Boolean);
  const route = parts.slice(parts.indexOf('ynab') + 1).join('/');

  try {
    const user = await familyMember(req);
    if (!user) return json({ error: 'not_family' }, 401);

    if (req.method === 'POST' && route === 'connect') {
      const body = await req.json().catch(() => ({}));
      const token = String(body?.token || '').trim();
      if (!/^[\w-]{20,200}$/.test(token)) return json({ error: 'That doesn’t look like a YNAB token. Copy the whole thing and paste it again.' }, 400);
      await ynab(token, '/user');   // throws if YNAB doesn't accept it
      const { error } = await db.from('ynab_connections')
        .upsert({ user_id: user.id, token, plan_id: null, added_at: new Date().toISOString() });
      if (error) throw error;
      return json({ ok: true });
    }
    if (req.method === 'POST' && route === 'disconnect') {
      const { error } = await db.from('ynab_connections').delete().eq('user_id', user.id);
      if (error) throw error;
      return json({ ok: true });
    }

    if (req.method === 'GET' && (route === 'status' || route === 'data')) {
      const { data: row, error } = await db.from('ynab_connections').select('token, plan_id').eq('user_id', user.id).maybeSingle();
      if (error) throw error;
      if (route === 'status') return json({ connected: !!row });
      if (!row) return json({ error: 'not_connected' }, 400);

      const list = ((await ynab(row.token, '/plans')).plans || []) as Row[];
      if (!list.length) return json({ error: 'There are no budgets in this YNAB account.' }, 404);
      // The budget asked for, else the one looked at last, else the one changed most recently.
      const wanted = url.searchParams.get('plan') || row.plan_id;
      const plan = list.find(p => p.id === wanted)
        || [...list].sort((a, b) => String(b.last_modified_on || '').localeCompare(String(a.last_modified_on || '')))[0];
      const full = await ynab(row.token, `/plans/${plan.id}`);
      if (plan.id !== row.plan_id) await db.from('ynab_connections').update({ plan_id: plan.id }).eq('user_id', user.id);
      return json({ plans: list.map(p => ({ id: p.id, name: p.name })), plan: slim(full.plan) });
    }
    return json({ error: 'not_found' }, 404);
  } catch (err) {
    if (err instanceof Friendly) return json({ error: err.message }, err.status);
    console.error(err);
    return json({ error: 'Something went wrong while reading YNAB. Try again in a minute.' }, 500);
  }
});
