import assert from 'node:assert/strict';
import { test } from 'node:test';
import { htmlToText, mailbox, parseMime } from '../src/mail.ts';
import { scaledTimeout, threadCpuMilliseconds } from './timeframes.ts';

const crlf = (lines: string[]) => lines.join('\r\n');

test('a multipart email gives its text part, decoded subject and sender, and attachment names without contents', () => {
  const raw = crlf([
    'From: =?utf-8?Q?Jo=C3=ABl_Bakker?= <Joel@Example.NL>',
    'To: requests+acme@agency.example',
    'Subject: =?utf-8?B?S2Fwb3R0ZSBrbm9w?= op de',
    '  checkout',
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="outer"',
    '',
    '--outer',
    'Content-Type: multipart/alternative; boundary=inner',
    '',
    '--inner',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    'De knop doet niets na het klikken. Cr=C3=A8me br=C3=BBl=C3=A9e =',
    'is de testnaam.',
    '--inner',
    'Content-Type: text/html; charset=utf-8',
    '',
    '<p>HTML version</p>',
    '--inner--',
    '--outer',
    'Content-Type: image/png; name="scherm.png"',
    'Content-Disposition: attachment; filename*=utf-8\'\'scherm%20afbeelding.png',
    'Content-Transfer-Encoding: base64',
    '',
    'iVBORw0KGgo=',
    '--outer--',
    '',
  ]);
  const mail = parseMime(Buffer.from(raw, 'utf8').toString('latin1'));
  assert.deepEqual(mail.from, { name: 'Joël Bakker', email: 'joel@example.nl' });
  assert.equal(mail.subject, 'Kapotte knop op de checkout');
  assert.equal(mail.text, 'De knop doet niets na het klikken. Crème brûlée is de testnaam.');
  assert.deepEqual(mail.attachments, ['scherm afbeelding.png']);
});

test('an HTML-only email becomes plain text with no markup, script or style left', () => {
  const raw = crlf([
    'From: client@example.com',
    'Subject: HTML only',
    'Content-Type: text/html; charset=iso-8859-1',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from('<html><head><style>p{color:red}</style><title>t</title></head><body><script>alert(1)</script><p>Hallo,</p><p>Zie <a href="https://example.com/page">de pagina</a> &amp; <b>het</b> menu:<br>caf\xe9</p><ul><li>één</li><li>twee</li></ul><img src=x onerror=alert(1)></body></html>', 'latin1').toString('base64'),
    '',
  ]);
  const mail = parseMime(raw);
  assert.equal(mail.text, 'Hallo,\n\nZie de pagina (https://example.com/page) & het menu:\ncafé\n\n- één\n- twee');
  assert.doesNotMatch(mail.text, /[<>]|alert|color/);
  assert.equal(htmlToText('<div>a<script>evil()</script></div><!-- x --><p>b &lt;c&gt;</p>'), 'a\n\nb <c>');
});

test('hostile HTML and sender addresses parse in time linear in their length', () => {
  const started = threadCpuMilliseconds();
  const size = 400_000;
  const fill = (piece: string) => piece.repeat(Math.ceil(size / piece.length));
  for (const piece of ['<a href="https://x.example/">', '<a', '<script>', '<style ', '<!--', '<', '</script ', '<a href=\'x\'></a ', '<br', '&lt;']) {
    assert.doesNotMatch(htmlToText(fill(piece)), /<script|<a\b/i, piece);
    parseMime(`From: x@example.com\r\nContent-Type: text/html\r\n\r\n${fill(piece)}`);
  }
  for (const piece of ['a', 'a@', '<a@', '<', '(', '<a@b', '"']) mailbox(fill(piece));
  const spent = threadCpuMilliseconds() - started;
  assert(spent < scaledTimeout(3000), `took ${Math.round(spent)} ms of CPU`);
});

test('HTML to text keeps links, drops raw-text elements and leaves unclosed ones as text', () => {
  assert.equal(htmlToText('<p>See <a href="https://x.example/a">the <b>page</b></a> or <a href="https://x.example/b">https://x.example/b</a>.</p>'), 'See the page (https://x.example/a) or https://x.example/b.');
  assert.equal(htmlToText('<a href="mailto:a@b.example">mail</a> <a href=\'/relative\'>rel</a>'), 'mail rel');
  assert.equal(htmlToText('<STYLE>p{}</style ><SCRIPT type=x>a()</SCRIPT>kept'), 'kept');
  assert.equal(htmlToText('before<script>after'), 'beforeafter');
  assert.equal(htmlToText('<a href="https://x.example/">never closed'), 'never closed');
  assert.equal(htmlToText('1 < 2 and 3 > 2<br/>x'), '1 2\nx');
  assert.equal(htmlToText('a<!-- never closed <b>bold</b>'), 'a', 'an unclosed comment runs to the end, as in a browser');
  assert.equal(htmlToText('<ul><li>one<li>two</ul>'), '- one\n- two');
  assert.deepEqual(mailbox('"Smith, J" <J@Example.com> <k@example.com>'), { name: 'Smith, J', email: 'j@example.com' });
  assert.deepEqual(mailbox('<not an address> Jane <jane@example.com>'), { name: '<not an address> Jane', email: 'jane@example.com' });
  assert.deepEqual(mailbox('reach me at (Jane) jane@example.com, thanks'), { name: 'Jane', email: 'jane@example.com' });
  assert.equal(mailbox('@example.com'), null);
  assert.equal(mailbox('jane@'), null);
});
