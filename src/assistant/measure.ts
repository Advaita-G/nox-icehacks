import type { Scene, SceneObject } from '../physics/scene.ts';
import type { Sample } from '../physics/engine.ts';

export function matchingParts(scene: Scene, name: string, selected: string): SceneObject[] {
  const key = name.trim().toLowerCase().replace(/^(?:the|a) /, '');
  if (/^(it|this|its|selected (?:part|object))$/.test(key)) return scene.objects.filter(o => o.id === selected);
  return scene.objects.filter(o => o.id.toLowerCase() === key || o.label.toLowerCase() === key);
}

/** A read comes from one frame, even while the experiment is running. */
export function readPhysics(text: string, scene: Scene, sample: Sample, selected: string): string | undefined {
  const question = text.replace(/['’]s /g, "'s ").replace(/^what's /, 'what is ');
  if (/^what is (?:the )?gravity$/.test(question)) {
    const { x, y, z } = scene.gravity;
    return `Gravity (x, y, z) is (${x}, ${y}, ${z}) m/s².`;
  }
  const speed = /^how fast is (.+?)(?: moving| going| rolling)?$/.exec(question);
  const location = /^where is (.+)$/.exec(question);
  const named = /^what is (?:the )?(.+?)(?:'s)? (speed|mass|position|velocity|friction|restitution)$/.exec(question);
  const of = /^what is (?:the )?(speed|mass|position|velocity|friction|restitution) of (.+)$/.exec(question);
  const name = speed?.[1] ?? location?.[1] ?? named?.[1] ?? of?.[2];
  if (!name) return undefined;
  const matches = matchingParts(scene, name, selected);
  if (matches.length !== 1) return matches.length ? 'More than one part matches. Select one and ask about it.' : 'I couldn’t find that part. Select it in the scene or use its name in Parts.';
  const part = matches[0]!, body = sample.bodies.find(b => b.objectId === part.id);
  if (!body) return 'No measurement is available for that part at this time.';
  const metric = speed ? 'speed' : location ? 'position' : named?.[2] ?? of?.[1];
  const time = sample.simulationTime.toFixed(3);
  if (metric === 'mass') return part.fixed ? `${part.label} is fixed in place.` : `${part.label} has a mass of ${part.mass} kg.`;
  if (metric === 'friction' || metric === 'restitution') return `${part.label} has a ${metric} coefficient of ${part[metric]}.`;
  if (metric === 'speed') return `${part.label} speed at ${time} s is ${body.speed.toFixed(3)} m/s.`;
  const {x, y, z} = metric === 'position' ? body.position : body.velocity;
  return `${part.label} ${metric} at ${time} s (x, y, z) is (${[x,y,z].map(n => n.toFixed(3)).join(', ')}) ${metric === 'position' ? 'm' : 'm/s'}.`;
}
