'use strict';
// Empacotador mínimo (sem dependências): o Code node do n8n não consegue dar `require`
// em arquivos locais, então cada node recebe só os módulos de src/lib que usa.

const fs = require('fs');
const path = require('path');

const REQUIRE_RE = /require\((['"])(\.{1,2}\/[^'"]+)\1\)/g;

function bundle(entryFile, replacements = {}) {
  const modules = new Map();

  function rewrite(file, src) {
    return src.replace(REQUIRE_RE, (m, q, rel) => {
      const dep = path.resolve(path.dirname(file), rel.endsWith('.js') ? rel : `${rel}.js`);
      return `__require('${add(dep)}')`;
    });
  }

  function add(file) {
    const id = path.basename(file, '.js');
    const known = modules.get(id);
    if (known) {
      if (known.file !== file) throw new Error(`Dois módulos com o mesmo nome: ${known.file} e ${file}`);
      return id;
    }
    const rec = { file, code: '' };
    modules.set(id, rec);
    rec.code = rewrite(file, fs.readFileSync(file, 'utf8').replace(/^'use strict';\n/m, '').trim());
    return id;
  }

  let entry = rewrite(entryFile, fs.readFileSync(entryFile, 'utf8').trim());
  for (const [key, value] of Object.entries(replacements)) entry = entry.split(key).join(value);
  if (/%[A-Z_]+%/.test(entry)) throw new Error(`Placeholder sem valor em ${entryFile}`);

  const header = '// n8n-ads-kit: código gerado a partir de src/ (npm run build). Para mudar a lógica, edite src/ e gere de novo.';
  if (!modules.size) return `${header}\n${entry}\n`;
  const defs = [...modules.entries()]
    .map(([id, m]) => `  '${id}': function (module, exports, __require) {\n${m.code.split('\n').map((l) => (l ? `    ${l}` : l)).join('\n')}\n  },`)
    .join('\n');
  return `${header}
const __modules = {
${defs}
};
const __cache = {};
function __require(id) {
  if (!__cache[id]) {
    const module = { exports: {} };
    __cache[id] = module;
    __modules[id](module, module.exports, __require);
  }
  return __cache[id].exports;
}

// ---------- node ----------
${entry}
`;
}

module.exports = { bundle };
