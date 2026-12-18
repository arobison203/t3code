import { useSyncExternalStore } from "react";

import completionUrl from "../assets/notification-completion.mp3";
import inputUrl from "../assets/notification-input.mp3";
import { playNotificationUrl, unlockNotificationAudio } from "../threadNotifications";
// Glass, Pluck, Chime and Bong are from Kenney's "Interface Sounds" 1.0, CC0 (kenney.nl).
import bongUrl from "./sounds/bong.mp3";
import chimeUrl from "./sounds/chime.mp3";
import glassUrl from "./sounds/glass.mp3";
// Klaxon (lab alerts) is generated: 0.2 s tones alternating 740/580 Hz plus odd harmonics, e.g.
// ffmpeg -f lavfi -i "aevalsrc='(0.42*sin(2*PI*F*t)+0.14*sin(6*PI*F*t)+0.06*sin(10*PI*F*t))*ENV':d=0.8"
// -b:a 64k klaxon.mp3, F = if(lt(mod(t,0.4),0.2),740,580), ENV a 10 ms fade in and 20 ms fade out
// per tone. The gateway's starter alert rules name it.
import klaxonUrl from "./sounds/klaxon.mp3";
import pluckUrl from "./sounds/pluck.mp3";

/** Rules store a sound's name; every device resolves names to its own audio. */
export const BUNDLED_SOUNDS: ReadonlyArray<{ readonly name: string; readonly url: string }> = [
  { name: "Complete", url: completionUrl },
  { name: "Attention", url: inputUrl },
  { name: "Glass", url: glassUrl },
  { name: "Pluck", url: pluckUrl },
  { name: "Chime", url: chimeUrl },
  { name: "Bong", url: bongUrl },
  { name: "Klaxon", url: klaxonUrl },
];

export const MAX_CUSTOM_SOUND_BYTES = 2 * 1024 * 1024;

const STORE_NAME = "sounds";
let database: Promise<IDBDatabase> | undefined;

function openDatabase() {
  return (database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("garage:bots-sounds", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      database = undefined;
      reject(request.error);
    };
  }));
}

async function withStore<A>(
  mode: IDBTransactionMode,
  use: (store: IDBObjectStore) => IDBRequest<A>,
): Promise<A> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = use(db.transaction(STORE_NAME, mode).objectStore(STORE_NAME));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

let customNames: ReadonlyArray<string> = [];
const listeners = new Set<() => void>();
const customUrls = new Map<string, string>();

async function refreshCustomSounds() {
  const keys = await withStore("readonly", (store) => store.getAllKeys());
  customNames = keys.map(String).toSorted((a, b) => a.localeCompare(b));
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) void refreshCustomSounds().catch(() => undefined);
  return () => void listeners.delete(listener);
}

/** Names of the sounds added on this device, sorted. */
export function useCustomSoundNames(): ReadonlyArray<string> {
  return useSyncExternalStore(
    subscribe,
    () => customNames,
    () => customNames,
  );
}

/** Stores the file under a name no other sound has, and returns that name. */
export async function addCustomSound(file: File): Promise<string> {
  const base = file.name.replace(/\.[^.]+$/, "").trim() || "Sound";
  const taken = new Set([...BUNDLED_SOUNDS.map((sound) => sound.name), ...customNames]);
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base} ${n}`;
  await withStore("readwrite", (store) => store.put(file, name));
  await refreshCustomSounds();
  return name;
}

export async function removeCustomSound(name: string) {
  await withStore("readwrite", (store) => store.delete(name));
  const url = customUrls.get(name);
  if (url) URL.revokeObjectURL(url);
  customUrls.delete(name);
  await refreshCustomSounds();
}

/** A name this device doesn't have plays the first bundled sound, so an opted-in alert still sounds. */
async function soundUrl(name: string): Promise<string> {
  const bundled = BUNDLED_SOUNDS.find((sound) => sound.name === name);
  if (bundled) return bundled.url;
  let url = customUrls.get(name);
  if (!url) {
    const blob = await withStore<unknown>("readonly", (store) => store.get(name)).catch(
      () => undefined,
    );
    if (!(blob instanceof Blob)) return BUNDLED_SOUNDS[0]!.url;
    url = URL.createObjectURL(blob);
    customUrls.set(name, url);
  }
  return url;
}

export async function playBotSound(name: string) {
  await playNotificationUrl(await soundUrl(name), () => true);
}

/** From a click, so the browser lets the audio start. */
export function previewBotSound(name: string) {
  unlockNotificationAudio();
  void playBotSound(name);
}
