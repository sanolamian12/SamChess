/** 부하 시험의 로그인 서버 흉내 (2026-12-17) — 공개 키와 `/user` 둘만. 열쇠는 `LOAD_KEY`(JWK 파일)가 없으면 새로 만든다 */
import { createServer } from 'node:http';
import { createPublicKey, generateKeyPairSync } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const file = process.env['LOAD_KEY'] ?? '/keys/key.json';
if (!existsSync(file)) writeFileSync(file, JSON.stringify(generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' })));
const pub = createPublicKey({ key: JSON.parse(readFileSync(file, 'utf8')), format: 'jwk' }).export({ format: 'jwk' });
createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url?.endsWith('/jwks.json')) { res.end(JSON.stringify({ keys: [{ ...pub, kid: 'load', alg: 'ES256', use: 'sig' }] })); return; }
  const token = req.headers.authorization?.slice(7) ?? '';
  const body = JSON.parse(Buffer.from(token.split('.')[1] ?? 'e30', 'base64url').toString()) as { sub?: string };
  res.end(JSON.stringify({ id: body.sub, aud: 'authenticated', role: 'authenticated' }));
}).listen(9000, () => console.log('auth stub 9000'));
