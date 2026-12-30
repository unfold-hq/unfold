import { build } from 'vite';
import { pageBuild } from '../vite.config.mjs';

/** Builds the hosted demo in `root`, a copy of `public/` with its recording, into `outDir`. Its host compresses by itself. */
export const buildHostedDemo = ({ root, outDir }) => build({ ...pageBuild({ root, outDir, early: ['core/theme.js'], copies: [] }), configFile: false, logLevel: 'error' });
