import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ASSETS } from '../src/config/assets.js';

const root = process.cwd();
const failures = [];

function walk(directory, predicate = () => true) {
    const results = [];
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) results.push(...walk(fullPath, predicate));
        else if (predicate(fullPath)) results.push(fullPath);
    }
    return results;
}

function flattenStrings(value) {
    if (typeof value === 'string') return [value];
    if (!value || typeof value !== 'object') return [];
    return Object.values(value).flatMap(flattenStrings);
}

const sourceFiles = walk(path.join(root, 'src'), (file) => file.endsWith('.js'));
for (const sourceFile of sourceFiles) {
    const syntax = spawnSync(process.execPath, ['--check', sourceFile], { encoding: 'utf8' });
    if (syntax.status !== 0) failures.push(`${path.relative(root, sourceFile)}: ${syntax.stderr.trim()}`);

    const source = fs.readFileSync(sourceFile, 'utf8');
    for (const match of source.matchAll(/^\s*import\s+[^'"]*from\s+['"](\.[^'"]+)['"]/gm)) {
        const importedPath = path.resolve(path.dirname(sourceFile), match[1]);
        if (!fs.existsSync(importedPath)) {
            failures.push(`${path.relative(root, sourceFile)} imports missing ${match[1]}`);
        }
    }
}

const assetPaths = [...new Set(flattenStrings(ASSETS).filter(
    (value) => value.startsWith('./public/') || value.startsWith('./assets/'),
))];
for (const assetPath of assetPaths) {
    if (!fs.existsSync(path.resolve(root, assetPath))) failures.push(`Missing asset: ${assetPath}`);
}

const indexSource = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
if (!indexSource.includes('src="./src/main.js"')) failures.push('index.html does not load ./src/main.js');

if (failures.length > 0) {
    console.error(failures.map((failure) => `- ${failure}`).join('\n'));
    process.exitCode = 1;
} else {
    console.log(`Project check passed: ${sourceFiles.length} source modules and ${assetPaths.length} configured assets.`);
}
