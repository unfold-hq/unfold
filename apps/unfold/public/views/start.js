import login from './login.js';
import walk from './walk.js';
import help from './help.js';
import now from './now.js';
import startWork from './start-work.js';
import ownWork from './own-work.js';
import ploegFeeds from './ploeg-common.js';
import retryTogether from './retry-together.js';
import linkedPermissions from './linked-permissions.js';
import palette from './palette.js';
import whatsNew from './whats-new.js';
import dialogs from './dialogs.js';
import { chrome } from '../shell.js';

/** The views the first page needs: signing in, the frame around every page, and Now. index.js holds these and all others, and arrives after them. */
export const startViews = [login, walk, help, now, startWork, ownWork, ploegFeeds, retryTogether, linkedPermissions, palette, chrome, whatsNew, dialogs];
