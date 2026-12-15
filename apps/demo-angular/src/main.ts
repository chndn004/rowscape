import { bootstrapApplication } from '@angular/platform-browser';
import { applyDesignTokens } from './tokens';
import { App } from './app';

applyDesignTokens();
bootstrapApplication(App).catch((err) => console.error(err));
