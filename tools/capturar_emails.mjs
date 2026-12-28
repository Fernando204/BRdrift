/**
 * Servidor SMTP de mentira para desenvolver: recebe os e-mails do jogo, não entrega a ninguém e mostra os links.
 *   node tools/capturar_emails.mjs [porta=2525] [pasta: por padrão, brdrift-emails na pasta temporária]
 * No servidor: CARGAME_SMTP_HOST=localhost CARGAME_SMTP_PORT=2525 CARGAME_SMTP_AUTH=false CARGAME_SMTP_STARTTLS=false
 *              CARGAME_MAIL_FROM="BRdrift <jogo@exemplo.com>"
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const port = Number(process.argv[2] || 2525), dir = process.argv[3] || join(tmpdir(), 'brdrift-emails');
mkdirSync(dir, { recursive: true });
let count = 0;

const decode = (body, encoding) => {
  if (/base64/i.test(encoding)) return Buffer.from(body, 'base64').toString('utf8');
  if (!/quoted-printable/i.test(encoding)) return body;
  return Buffer.from(body.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8');
};
/** A parte html ou de texto da mensagem, já decodificada. */
function part(raw, type) {
  const at = raw.search(new RegExp(`^Content-Type: text/${type}`, 'mi'));
  if (at < 0) return '';
  const rest = raw.slice(at), split = rest.search(/\r?\n\r?\n/), head = rest.slice(0, split);
  return decode(rest.slice(split).split(/\r?\n--[-=_\w.]+/)[0].trim(), /Content-Transfer-Encoding: *(\S+)/i.exec(head)?.[1] || '');
}

createServer(socket => {
  let buffer = '', data = false, to = [];
  const say = line => socket.write(line + '\r\n');
  socket.setEncoding('latin1');
  socket.on('error', () => {});
  socket.on('data', chunk => {
    buffer += chunk;
    for (;;) {
      if (data) {
        const end = buffer.indexOf('\r\n.\r\n');
        if (end < 0) return;
        const raw = buffer.slice(0, end).replace(/^\.\./gm, '.');
        buffer = buffer.slice(end + 5);
        data = false;
        const name = String(++count).padStart(3, '0'), html = part(raw, 'html'), text = part(raw, 'plain');
        writeFileSync(join(dir, name + '.eml'), raw, 'latin1');
        writeFileSync(join(dir, name + '.html'), html);
        writeFileSync(join(dir, name + '.txt'), `Para: ${to.join(', ')}\n\n${text}`);
        console.log(`#${name} para ${to.join(', ')} ${/https?:\S+#\S+/.exec(text)?.[0] || ''}`);
        to = [];
        say('250 OK');
        continue;
      }
      const nl = buffer.indexOf('\r\n');
      if (nl < 0) return;
      const line = buffer.slice(0, nl), cmd = line.slice(0, 4).toUpperCase();
      buffer = buffer.slice(nl + 2);
      if (cmd === 'EHLO' || cmd === 'HELO') say('250 capturador');
      else if (cmd === 'RCPT') to.push(/<(.*?)>/.exec(line)?.[1]), say('250 OK');
      else if (cmd === 'DATA') data = true, say('354 Pode mandar');
      else if (cmd === 'QUIT') say('221 Tchau'), socket.end();
      else say('250 OK');
    }
  });
  say('220 capturador de e-mails do BRdrift');
}).listen(port, '127.0.0.1', () => console.log(`Capturando e-mails em 127.0.0.1:${port}, pasta ${dir}`));
