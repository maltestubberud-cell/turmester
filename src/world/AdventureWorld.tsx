import { useEffect, useRef, type MutableRefObject } from 'react';
import type { Presence } from '../lib/types';
import { WorldScene, type SceneHandlers, type ScenePlayer } from './scene';

export interface AdventureWorldProps {
  /** The player using this device. */
  self: ScenePlayer;
  /** All players in the room (including self; the scene filters self out). */
  players: ScenePlayer[];
  /** Collectible ids already picked up by this player. */
  collected: string[];
  /** Challenge spot index (0-4) currently highlighted, or null. */
  objective: number | null;
  /** Whether the objective ring is interactive (question open). */
  objectiveActive: boolean;
  /** Disable movement input, e.g. while a quiz sheet covers the screen. */
  inputEnabled: boolean;
  /** Live remote presence map (id -> presence). */
  presenceRef: MutableRefObject<Record<string, Presence>>;
  /** Scene callbacks; the wrapper always calls the latest handlers. */
  handlers: SceneHandlers;
  /** Filled with the running scene instance while mounted. */
  sceneRef: MutableRefObject<WorldScene | null>;
}

/**
 * Thin React bridge around the imperative Three.js WorldScene: creates the scene once
 * on mount, pushes prop changes into it and disposes GPU resources on unmount.
 */
export function AdventureWorld({
  self,
  players,
  collected,
  objective,
  objectiveActive,
  inputEnabled,
  presenceRef,
  handlers,
  sceneRef,
}: AdventureWorldProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const selfRef = useRef(self);
  selfRef.current = self;
  const presenceGetterRef = useRef(presenceRef);
  presenceGetterRef.current = presenceRef;

  // Create the scene once. Handlers are proxied so the scene never holds stale closures.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    const cores = typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : 8;
    const lowPower = coarse || cores <= 4 || window.innerWidth < 820;

    const proxy: SceneHandlers = {
      onCollectRequest: (itemId) => {
        const fn = handlersRef.current.onCollectRequest;
        return fn ? fn(itemId) : Promise.resolve(true);
      },
      onCheckpoint: (cp) => handlersRef.current.onCheckpoint?.(cp),
      onChallengeSpot: (index, spot) => handlersRef.current.onChallengeSpot?.(index, spot),
      onNearby: (label) => handlersRef.current.onNearby?.(label),
      onZone: (zone) => handlersRef.current.onZone?.(zone),
      onMove: (sample) => handlersRef.current.onMove?.(sample),
    };

    let scene: WorldScene | null = null;
    try {
      scene = new WorldScene({
        container,
        self: selfRef.current,
        handlers: proxy,
        getPresence: () => presenceGetterRef.current.current,
        lowPower,
      });
      sceneRef.current = scene;
    } catch (err) {
      console.error('TURMESTER: could not start the 3D world', err);
      sceneRef.current = null;
    }

    return () => {
      try {
        scene?.dispose();
      } catch {
        /* renderer may already be gone */
      }
      sceneRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selfKey = `${self.id}|${self.name}|${self.isHost}|${self.character.outfit}|${self.character.accessory}`;
  useEffect(() => {
    sceneRef.current?.updateSelf(self);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selfKey]);

  const playersKey = players
    .map((p) => `${p.id}:${p.name}:${p.isHost ? 1 : 0}:${p.character.outfit}:${p.character.accessory}`)
    .join('|');
  useEffect(() => {
    sceneRef.current?.updatePlayers(players);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playersKey]);

  const collectedKey = collected.join(',');
  useEffect(() => {
    sceneRef.current?.setCollected(collected);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collectedKey]);

  useEffect(() => {
    sceneRef.current?.setObjective(objective, objectiveActive);
  }, [objective, objectiveActive, sceneRef]);

  useEffect(() => {
    sceneRef.current?.setInputEnabled(inputEnabled);
  }, [inputEnabled, sceneRef]);

  return <div className="world-canvas" ref={containerRef} data-testid="adventure-world" />;
}
