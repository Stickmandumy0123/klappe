#!/bin/sh
# Copies the third-party files the app serves out of node_modules. Run after `npm install`.
set -e
cd "$(dirname "$0")/.."
N=node_modules
cp $N/mediabunny/dist/bundles/mediabunny.min.mjs vendor/mediabunny.mjs
cp $N/@mediabunny/aac-encoder/dist/bundles/mediabunny-aac-encoder.min.mjs vendor/aac-encoder.mjs
cp $N/mediabunny/LICENSE vendor/LICENSE-mediabunny.txt
mkdir -p vendor/ai; cp $N/@jitsi/rnnoise-wasm/dist/rnnoise.js $N/@jitsi/rnnoise-wasm/dist/rnnoise.wasm vendor/ai/
for f in asyncify.mjs asyncify.wasm mjs wasm; do cp $N/onnxruntime-web/dist/ort-wasm-simd-threaded.$f vendor/ai/; done
cp $N/@jitsi/rnnoise-wasm/LICENSE vendor/ai/LICENSE-apache-2.0.txt # rnnoise-wasm
# transformers.js is loaded by js/ai-worker.js: after an update change LIB and SHA there
cp $N/lucide-static/LICENSE vendor/LICENSE-lucide.txt
cp $N/@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2 vendor/fonts/figtree.woff2
f() { cp "$N/@fontsource/$1/files/$1-$2-$3-normal.woff2" "vendor/fonts/$4.woff2"; }
f anton latin 400 anton; f bebas-neue latin 400 bebas; f pacifico latin 400 pacifico
f permanent-marker latin 400 marker; f playfair-display latin 700 playfair; f playfair-display latin 400 playfair-400
f montserrat latin 800 montserrat; f montserrat latin 500 montserrat-500
f lalezar arabic 400 lalezar-ar; f lalezar latin 400 lalezar
f vazirmatn arabic 400 vazirmatn-ar; f vazirmatn arabic 700 vazirmatn-ar-700; f vazirmatn latin 400 vazirmatn; f vazirmatn latin 700 vazirmatn-700
# icon sprite, only what the UI uses
node --input-type=module -e '
import fs from "node:fs";
const src=fs.readdirSync("js").map(f=>fs.readFileSync("js/"+f,"utf8")).join("\n")+fs.readFileSync("index.html","utf8");
const names=[...new Set([...src.matchAll(/["\x27#]([a-z][a-z0-9-]*)["\x27]/g)].map(m=>m[1]))].filter(n=>fs.existsSync("node_modules/lucide-static/icons/"+n+".svg")).sort();
const out=names.map(n=>{const p="node_modules/lucide-static/icons/"+n+".svg";if(!fs.existsSync(p)){console.error("missing icon",n);process.exitCode=1;return"";}
return `<symbol id="${n}" viewBox="0 0 24 24">`+fs.readFileSync(p,"utf8").replace(/<!--[^]*?-->/g,"").replace(/<svg[^]*?>/,"").replace("</svg>","").replace(/\s+/g," ")+"</symbol>";});
fs.writeFileSync("vendor/icons.svg",`<svg xmlns="http://www.w3.org/2000/svg">${out.join("")}</svg>`);console.log(names.length+" icons");'
