import type { MapId } from '@iron/rules';
import { art as europe } from './europe.js';
import { art as haunted } from './haunted.js';
import { art as little } from './little.js';
import { art as usa } from './usa.js';
import { art as world } from './world.js';

/** Background art for a map: sea colour, land shapes (path, fill index) and optional decoration SVG. */
export interface MapArt {
  id: string;
  title: string;
  sea: string;
  theme: 'light' | 'dark';
  land: [string, number][];
  decor?: string;
  /** 'vintage': old survey-map look with a score track frame around the board. */
  style?: 'vintage';
}

export const ART: Record<MapId, MapArt> = { usa: { ...usa, style: 'vintage', sea: '#b9cdd6' }, europe, world, little, haunted };
