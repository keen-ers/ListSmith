// Preset vibes as color cards, one group at a time. Color comes from the vibe's mood and energy.
import { PRESET_GROUPS, PRESETS, type Vibe } from '../lib/vibes';
import { vibeColors } from '../lib/cover';
import { usePersisted } from '../lib/persist';
import { useStyle } from '../lib/theme';

export default function PresetCards({ current, onPick }: { current: string; onPick: (v: Vibe) => void }) {
  const curGroup = PRESETS.find((p) => p.name === current)?.group;
  const [group, setGroup] = usePersisted<string>('listsmith.presetGroup', curGroup ?? PRESET_GROUPS[0]);
  const style = useStyle();
  const shown = PRESETS.filter((p) => p.group === ((PRESET_GROUPS as string[]).includes(group) ? group : PRESET_GROUPS[0]));
  return (
    <div className="stack tight">
      <div className="chips" role="tablist" aria-label="Vibe groups">
        {PRESET_GROUPS.map((g) => (
          <button key={g} role="tab" aria-selected={group === g} className={group === g ? 'chip on' : 'chip'} onClick={() => setGroup(g)}>
            {g}{curGroup === g && group !== g ? ' •' : ''}
          </button>
        ))}
      </div>
      <div className={`presetgrid presets-${style}`}>
        {shown.map((p) => {
          const [a, b] = vibeColors(p.ranges.energy?.ideal ?? 0.5, p.ranges.valence?.ideal ?? 0.5);
          const on = current === p.name;
          return (
            // Studio: color cards. Liner Notes: outlined type. Mixing Desk: hardware buttons with a colored LED.
            <button key={p.name} className={on ? 'presetcard on' : 'presetcard'} aria-pressed={on}
              style={style === 'studio' || style === 'classic' ? { background: `linear-gradient(135deg, ${a}, ${b})` } : { ['--led' as string]: b }}
              onClick={() => onPick(structuredClone(p))} title={p.description}>
              {style === 'desk' && <i className="led" aria-hidden="true" />}
              <b>{p.name}</b>
              {style !== 'desk' && <span>{p.description}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
