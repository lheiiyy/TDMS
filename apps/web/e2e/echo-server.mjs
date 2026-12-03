// FS-15-E2E: tiny local server for the e2e checks. It answers POST /api/v1/auth/sign-in with a
// TDMS envelope that says only whether a `tdms_session` cookie and the `X-TDMS-CSRF` header
// arrived. It never returns the cookie value or the request body.
import { createServer } from 'node:http';

const port = Number(process.env.ECHO_PORT ?? 4175);

createServer((req, res) => {
  const cookie = String(req.headers.cookie ?? '');
  const meta = {
    cookie_seen: /(^|;\s*)tdms_session=/.test(cookie),
    csrf_header: req.headers['x-tdms-csrf'] ?? null,
    method: req.method,
  };
  req.resume();
  res.setHeader('content-type', 'application/json');
  res.end(
    JSON.stringify({
      ok: true,
      data: {
        user: {
          user_id: 'USR-T1',
          hr_employee_no: '9001',
          short_name: 'Test User',
          role_code: 'ADMIN',
        },
        must_change_password: false,
      },
      meta,
    }),
  );
}).listen(port, '127.0.0.1');
