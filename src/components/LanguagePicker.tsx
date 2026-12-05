// Pick the languages you listen to. Songs ListSmith is fairly sure are in another language are left out.
import { LANGUAGES } from '../lib/language';

export default function LanguagePicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="chips">
      <button className={value.length === 0 ? 'chip on' : 'chip'} onClick={() => onChange([])}>Any language</button>
      {Object.entries(LANGUAGES).map(([code, name]) => {
        const on = value.includes(code);
        return <button key={code} className={on ? 'chip on' : 'chip'} aria-pressed={on}
          onClick={() => onChange(on ? value.filter((x) => x !== code) : [...value, code])}>{on ? '✓ ' : ''}{name}</button>;
      })}
    </div>
  );
}
