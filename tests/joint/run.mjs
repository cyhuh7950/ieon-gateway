// F67 공동 시험 실행. WSL(Docker)에서만 돈다: ITMARU_DIR=<빌드한 잇마루 폴더> node tests/joint/run.mjs [파일]
// 잇마루는 소개 문서를 공개 주소의 https에서만 읽는다. 코드를 고치지 않고 맞추려고 바깥과 끊긴 도커 망의 주소를 공개 주소로 쓰고,
// 이름(*.localhost)과 인증서는 이 실행 안에서만 통한다. 인증서의 비밀 쪽은 파일로 쓰지 않는다. 끝나면 망과 폴더를 지운다.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'linux' || !process.env.ITMARU_DIR) throw new Error('WSL에서 ITMARU_DIR을 주고 실행합니다');
const n = Number(process.env.JOINT_NET ?? 0) * 16; const ip = `25.77.77.${n + 1}`; /* 둘을 함께 돌릴 때는 JOINT_NET을 다르게 준다(0–15) */ const net = `ieon-joint-${process.pid}`; const dir = mkdtempSync(join(tmpdir(), 'ieon-joint-')); const docker = (...a) => execFileSync('docker', a, { stdio: 'pipe' });
const pem = execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', '-', '-out', '-', '-days', '2', '-subj', '/CN=ieon-joint', '-addext', 'subjectAltName=DNS:itmaru.localhost,DNS:ieon.localhost,DNS:other.localhost'], { encoding: 'utf8', stdio: 'pipe' });
const part = (kind) => new RegExp(`-----BEGIN ${kind}-----[\\s\\S]+?-----END ${kind}-----\\n`).exec(pem)[0]; const cert = part('CERTIFICATE');
writeFileSync(join(dir, 'cert.crt'), cert); writeFileSync(join(dir, 'hosts'), `127.0.0.1 localhost itmaru.localhost\n${ip} ieon.localhost other.localhost\n`);
docker('network', 'create', '--internal', '--subnet', `25.77.77.${n}/28`, '--gateway', ip, net);
const file = process.argv[2] ?? fileURLToPath(new URL('f67.joint.mjs', import.meta.url));
const child = spawn('unshare', ['-Urm', 'bash', '-c', 'mount --bind "$0" /etc/hosts && exec node "$@"', join(dir, 'hosts'), ...(process.env.JOINT_PLAIN ? [] : ['--test', '--test-reporter=spec', ...(process.env.JOINT_NAME ? [`--test-name-pattern=${process.env.JOINT_NAME}`] : [])]), file],
  { stdio: 'inherit', env: { ...process.env, JOINT_PUBLIC_IP: ip, NODE_EXTRA_CA_CERTS: join(dir, 'cert.crt'), JOINT_TLS: JSON.stringify({ cert, key: part('PRIVATE KEY') }) } });
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s));
child.on('exit', (code) => { try { docker('network', 'rm', net); } finally { rmSync(dir, { recursive: true, force: true }); process.exit(code ?? 1); } });
