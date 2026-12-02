'use strict';
// Roda o código de um Code node do jeito que o n8n roda: corpo de função assíncrona,
// num contexto isolado, sem require/process/Buffer, com $, $input e $getWorkflowStaticData.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const WORKFLOWS = path.resolve(__dirname, '..', '..', 'workflows');

function loadWorkflow(slug) {
  return JSON.parse(fs.readFileSync(path.join(WORKFLOWS, `${slug}.json`), 'utf8'));
}

const toItems = (list) => (list || []).map((json) => ({ json }));

/**
 * @param workflow JSON do workflow
 * @param nodeName nome do Code node
 * @param ctx.outputs { 'Nome do node': [json, ...] } com o que cada node anterior produziu
 * @param ctx.input   itens de entrada (json) do node
 */
async function runCodeNode(workflow, nodeName, { outputs = {}, input = [{}], staticData = {}, now } = {}) {
  const node = workflow.nodes.find((n) => n.name === nodeName);
  if (!node) throw new Error(`Node não encontrado: ${nodeName}`);
  if (node.type !== 'n8n-nodes-base.code') throw new Error(`${nodeName} não é Code node`);

  const $ = (name) => {
    if (!(name in outputs)) throw new Error(`Referenced node is unexecuted: ${name}`);
    const items = toItems(outputs[name]);
    return { first: () => items[0], last: () => items[items.length - 1], all: () => items, isExecuted: true };
  };
  const inputItems = toItems(input);
  const $input = { first: () => inputItems[0], last: () => inputItems[inputItems.length - 1], all: () => inputItems };

  const context = vm.createContext({ console: { log() {}, warn() {}, error() {} } });
  if (now) {
    // Congela o relógio dentro do sandbox para testes determinísticos.
    vm.runInContext(`(() => { const R = Date; const t = ${now.getTime()};
      class D extends R { constructor(...a) { if (a.length) super(...a); else super(t); } static now() { return t; } }
      globalThis.Date = D; })();`, context);
  }
  const fn = vm.runInContext(`(async function ($, $input, $getWorkflowStaticData) {\n${node.parameters.jsCode}\n})`, context, { filename: `${nodeName}.js` });
  const result = await fn($, $input, () => staticData);
  if (!Array.isArray(result)) throw new Error(`${nodeName} deve retornar um array de itens`);
  for (const it of result) if (!it || typeof it.json !== 'object') throw new Error(`${nodeName} retornou item sem json`);
  // Devolve objetos "normais" (fora do contexto vm) para comparar nos testes.
  return JSON.parse(JSON.stringify(result.map((i) => i.json)));
}

module.exports = { loadWorkflow, runCodeNode };
