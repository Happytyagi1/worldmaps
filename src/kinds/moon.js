// The Moon map (draft: no data yet). See body-sites.js.
import { bodyKind, SITE_TYPES } from './body-sites.js';

export const SECTORS = SITE_TYPES;
export default bodyKind('moon', { one: 'site', many: 'sites' });
