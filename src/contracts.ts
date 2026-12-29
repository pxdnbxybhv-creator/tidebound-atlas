/** Shared types for Tidebound Atlas. Coordinates are metres in x/z on an invented estuary. */
export type Point = { x: number; z: number };
export type ShipKind = 'skiff' | 'rice' | 'sail';
export type Scenario = 'neap' | 'spring' | 'storm';
export type ShipSpec = { id: ShipKind; name: string; draft: number; mast: number; speed: number; color: string };
export type Hydro = { water: boolean; depth: number; level: number; current: Point; bridge: number | null; safe: boolean };
export type BoatState = { position: Point; heading: number; velocity: Point; grounded: boolean; collided: boolean };
export type BoatInput = { target: Point | null; throttle: number };
export type Reading = { id: string; point: Point; time: number; scenario: Scenario; depth: number; current: Point; level: number; method: 'float' | 'pole' | 'gauge' };
export type Chart = { waypoints: Point[]; depart: number; ship: ShipKind; notes: string; validated: boolean };
export type Mission = { id: string; title: string; description: string; ship: ShipKind; destination: Point; reward: number };
export type Voyage = { ship:ShipKind; scenario:Scenario; depart:number; position:Point; arrived:boolean; reason:string; waypoints:Point[] };
export type GameState = {
 time: number; scenario: Scenario; ship: ShipKind; boat: BoatState; readings: Reading[]; chart: Chart; missions: Mission[]; missionIndex: number; coins: number; fulfilled: string[]; notice: string; speed: number; paused: boolean; trialActive?: boolean; trialIndex?: number; trialOffRoute?:boolean; voyages?: Voyage[]; npc: { boat: BoatState; ship: ShipKind; active: boolean; arrived: boolean; routeIndex: number; stalled?: number; elapsed?: number; contact?: number; groundTime?: number; route?: Point[] } | null;
};
export type GameAction = {type:'setTarget';point:Point} | {type:'measure';method:Reading['method']} | {type:'mark';point:Point} | {type:'clearChart'} | {type:'undoMark'} | {type:'depart';time:number} | {type:'ship';ship:ShipKind} | {type:'scenario';scenario:Scenario} | {type:'startTrial'} | {type:'dispatch'} | {type:'speed';speed:number} | {type:'pause'} | {type:'resetBoat'} | {type:'resetAll'} | {type:'notes';notes:string};
