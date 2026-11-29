// Reads an AutoCAD DWG with LibreDWG (WebAssembly build, npm package @mlightcad/libredwg-web) and writes its
// drawing database as JSON for tools/build_design.py.   node tools/dwg_to_json.mjs "op ashig.dwg" out.json
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { Dwg_File_Type, LibreDwg } from '@mlightcad/libredwg-web';

const [inp, outp] = process.argv.slice(2);
if (!inp || !outp) { console.error('usage: node tools/dwg_to_json.mjs drawing.dwg out.json'); process.exit(2); }
const pkg = join(dirname(createRequire(import.meta.url).resolve('@mlightcad/libredwg-web')), '..');   // the package folder
const lib = await LibreDwg.create(join(pkg, 'wasm') + '/');
const dwg = lib.dwg_read_data(new Uint8Array(readFileSync(inp)), Dwg_File_Type.DWG);
if (!dwg) { console.error('could not read', inp); process.exit(1); }
const db = lib.convert(dwg);
delete db.thumbnailImage;
writeFileSync(outp, JSON.stringify(db));
lib.dwg_free(dwg);
console.log(`${outp}: ${db.entities.length} entities`);
