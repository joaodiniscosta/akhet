// Compiles the probe. `node contracts/compile.mjs` rewrites src/engine/probe-code.js;
// the tests compile it again and check that the committed bytecode matches the source.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import solc from 'solc';

export function compile(sources) {
  const input = {
    language: 'Solidity',
    sources: Object.fromEntries(Object.entries(sources).map(([name, content]) => [name, { content }])),
    settings: {
      optimizer: { enabled: true, runs: 200 },
      evmVersion: 'paris',
      metadata: { bytecodeHash: 'none', appendCBOR: false },
      outputSelection: { '*': { '*': ['evm.deployedBytecode.object'] } },
    },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (output.errors ?? []).filter((e) => e.severity === 'error');
  if (errors.length) throw new Error(errors.map((e) => e.formattedMessage).join('\n'));
  return Object.fromEntries(
    Object.values(output.contracts).flatMap((c) =>
      Object.entries(c).map(([name, { evm }]) => [name, `0x${evm.deployedBytecode.object}`]),
    ),
  );
}

export const probe = () =>
  compile({ 'Probe.sol': readFileSync(new URL('./Probe.sol', import.meta.url), 'utf8') }).Probe;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const code = probe();
  writeFileSync(
    new URL('../src/engine/probe-code.js', import.meta.url),
    `// Built from contracts/Probe.sol by contracts/compile.mjs. Do not edit.\nexport const PROBE = '${code}';\n`,
  );
  console.log(`${(code.length - 2) / 2} bytes`);
}
