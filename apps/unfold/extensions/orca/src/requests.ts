import type { PanelEvents, Requests } from './contract.ts';

declare module 'orca' {
  interface PluginRequests extends Requests {}
  interface PluginPanelEvents extends PanelEvents {}
}
