// The search tool in the plain version, in a Chrome without 3D.
import { test } from '@playwright/test';
import { searchTool } from './at_rest.ts';

test.use({ launchOptions: { args: ['--disable-3d-apis', '--ozone-platform=headless'] } });
searchTool();
