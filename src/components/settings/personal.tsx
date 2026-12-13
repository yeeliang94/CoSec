'use client';
import { useEffect, useRef, useState } from 'react';
import type { Preferences } from '@/domain/model';
import { useWorkspace, request } from '@/components/workspace';
import { Dropdown, Field, SectionHead } from '@/components/ui';
import { errorOf, useResult } from './shared';

const TEXT_SIZES = [
  { value: 'default', label: 'Default' },
  { value: 'large', label: 'Large' },
  { value: 'larger', label: 'Larger' },
];
const DENSITIES = [
  { value: 'comfortable', label: 'Comfortable' },
  { value: 'compact', label: 'Compact' },
];

/** The reader's own preferences. Each one applies and saves as soon as it is changed. */
export function Personal() {
  const { data, refresh } = useWorkspace();
  const [draft, setDraft] = useState<Preferences | null>(null);
  const result = useResult();
  const saving = useRef(false);
  const waiting = useRef<Preferences | null>(null);
  const savedPreferences = data?.actor.preferences;
  useEffect(() => {
    if (!savedPreferences) return;
    const app = document.querySelector('.application');
    function apply(value: Preferences) {
      if (!app) return;
      app.classList.remove(
        'text-default',
        'text-large',
        'text-larger',
        'density-comfortable',
        'density-compact',
        'reduce-motion',
      );
      app.classList.add('text-' + value.textSize, 'density-' + value.density);
      if (value.reducedMotion) app.classList.add('reduce-motion');
    }
    apply(draft ?? savedPreferences);
    return () => apply(savedPreferences);
  }, [draft, savedPreferences]);
  if (!data) return null;
  const preferences = draft || data.actor.preferences;
  /**
   * Applies a change at once and saves it. One save runs at a time: a change made meanwhile waits,
   * and only the latest one is sent next. A failed save puts back the last saved preferences.
   */
  async function choose(next: Preferences) {
    setDraft(next);
    result.clear();
    if (saving.current) {
      waiting.current = next;
      return;
    }
    saving.current = true;
    let value: Preferences | null = next;
    try {
      while (value) {
        waiting.current = null;
        await request('/api/preferences', value);
        await refresh();
        value = waiting.current;
      }
      setDraft(null);
      result.show('Preferences saved');
    } catch (e) {
      waiting.current = null;
      await refresh().catch(() => undefined);
      setDraft(null);
      result.show(errorOf(e, 'Preferences not saved'), true);
    } finally {
      saving.current = false;
    }
  }
  return (
    <section className="sec settings-sec">
      <SectionHead title="Personal preferences" />
      <div className="form">
        {result.line}
        <Field label="Text size">
          <Dropdown
            options={TEXT_SIZES}
            value={preferences.textSize}
            onChange={(value) =>
              void choose({ ...preferences, textSize: value as Preferences['textSize'] })
            }
          />
        </Field>
        <Field label="List density">
          <Dropdown
            options={DENSITIES}
            value={preferences.density}
            onChange={(value) =>
              void choose({ ...preferences, density: value as Preferences['density'] })
            }
          />
        </Field>
        <label className="check">
          <input
            type="checkbox"
            checked={preferences.reducedMotion}
            onChange={(e) => void choose({ ...preferences, reducedMotion: e.target.checked })}
          />
          <span>Reduce motion</span>
        </label>
      </div>
    </section>
  );
}
