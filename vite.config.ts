import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { execSync } from 'node:child_process';

// Each fork builds an app that talks to its own repo.
const repo = process.env.GITHUB_REPOSITORY
  ?? execSync('git remote get-url origin').toString().trim().match(/[/:]([^/:]+\/[^/]+?)(?:\.git)?$/)?.[1];
if (!repo) throw new Error('Could not tell which GitHub repo this is. Set GITHUB_REPOSITORY to owner/name.');

export default defineConfig({ base: './', plugins: [preact()], define: { __REPO__: JSON.stringify(repo) }, build: { target: 'es2022' } });
