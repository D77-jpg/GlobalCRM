'use strict';
// Run inside the optional parser image, from /app, with --network none.
// All fixtures are generated in memory; no customer documents or credentials.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const path = require('node:path');

const fixtureScript = String.raw`
import base64, io, json, zipfile
from PIL import Image, ImageDraw, ImageFont
fixtures = {}
def put(name, data): fixtures[name] = base64.b64encode(data).decode()
text = 'Cotton pouch\n640 pcs\n30 x 40 cm'
put('txt', text.encode())
put('csv', b'Product,Quantity,Size\nCotton pouch,640,30 x 40 cm\n')
def office(kind, files):
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_STORED) as z:
        z.writestr('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>')
        for name, body in files.items(): z.writestr(name, body)
    put(kind, out.getvalue())
office('docx', {'word/document.xml': '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Cotton pouch 640 pcs 30 x 40 cm</w:t></w:r></w:p></w:body></w:document>'})
office('xlsx', {'xl/workbook.xml': '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Requirements" sheetId="1" r:id="rId1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>', 'xl/worksheets/sheet1.xml': '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Product</t></is></c><c r="B1" t="inlineStr"><is><t>Quantity</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Cotton pouch</t></is></c><c r="B2"><v>640</v></c></row></sheetData></worksheet>'})
content = b'BT /F1 18 Tf 50 720 Td (Cotton pouch 640 pcs 30 x 40 cm) Tj ET'
objects = [b'<< /Type /Catalog /Pages 2 0 R >>', b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>', b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>', b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', b'<< /Length '+str(len(content)).encode()+b' >>\nstream\n'+content+b'\nendstream']
pdf = b'%PDF-1.4\n'; offsets = []
for n, obj in enumerate(objects, 1):
    offsets.append(len(pdf)); pdf += str(n).encode()+b' 0 obj\n'+obj+b'\nendobj\n'
xref = len(pdf); pdf += b'xref\n0 6\n0000000000 65535 f \n'
for offset in offsets: pdf += ('%010d 00000 n \n' % offset).encode()
pdf += b'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+str(xref).encode()+b'\n%%EOF\n'
put('pdf', pdf)
image = Image.new('RGB', (900, 240), 'white')
draw = ImageDraw.Draw(image)
draw.multiline_text((30, 25), 'COTTON POUCH\n640 PCS\n30 X 40 CM', fill='black', font=ImageFont.load_default(size=36), spacing=15)
out = io.BytesIO(); image.save(out, format='PNG'); put('png', out.getvalue())
print(json.dumps(fixtures))
`;

async function main() {
  assert(process.env.KNOWLEDGE_PYTHON, 'Parser interpreter must be configured');
  const verify = spawnSync(process.env.KNOWLEDGE_PYTHON, ['-I', 'parsers/verify_runtime.py'], { encoding: 'utf8' });
  assert.equal(verify.status, 0, 'Offline parser installation verification failed');
  const fixtures = spawnSync(process.env.KNOWLEDGE_PYTHON, ['-I', '-c', fixtureScript], { encoding: 'utf8' });
  assert.equal(fixtures.status, 0, 'Synthetic fixture generation failed');
  const { runParser } = require(path.resolve('dist/services/knowledge/parser-process'));
  const rows = [];
  for (const [extension, encoded] of Object.entries(JSON.parse(fixtures.stdout))) {
    const data = Buffer.from(encoded, 'base64');
    const start = Date.now();
    const result = await runParser(data, extension, createHash('sha256').update(data).digest('hex'), new AbortController().signal, async () => {});
    const text = result.chunks.map(chunk => chunk.content).join('\n');
    assert.match(text, /cotton\s+pouch/i, `${extension}: product missing`);
    assert.match(text, /640/, `${extension}: quantity missing`);
    assert(result.chunks.every(chunk => createHash('sha256').update(chunk.content).digest('hex') === chunk.contentHash));
    rows.push({ extension, state: result.state, chunks: result.chunks.length, ms: Date.now() - start });
  }
  await assert.rejects(runParser(Buffer.from('fictional'), 'txt', '0'.repeat(64), new AbortController().signal, async () => {}), error => error.code === 'hash_mismatch');
  const corrupt = Buffer.from('Not a PDF');
  await assert.rejects(runParser(corrupt, 'pdf', createHash('sha256').update(corrupt).digest('hex'), new AbortController().signal, async () => {}), error => error.code === 'format_mismatch');
  console.log(JSON.stringify({ at: new Date().toISOString(), installation: JSON.parse(verify.stdout), rows, hashMismatchRejected: true, formatMismatchRejected: true, syntheticOnly: true, productionChanged: false }));
}

main().catch(error => { console.error('PARSER_RUNTIME_SMOKE_FAILED ' + error.name + ': ' + error.message); process.exitCode = 1; });
