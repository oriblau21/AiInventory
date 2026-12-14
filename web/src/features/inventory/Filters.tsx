import { includes, isEmpty, map, without } from 'lodash-es';
import { RISK_LEVELS, VERDICTS, type RiskLevel, type Verdict } from '../../api/apps';
import { label } from './format';

interface ChipGroupProps<T extends string> {
  name: string;
  options: readonly T[];
  selected: readonly T[];
  onChange: (next: T[]) => void;
}

/** Multi-select toggle chips. Nothing selected means no filter. */
function ChipGroup<T extends string>({ name, options, selected, onChange }: ChipGroupProps<T>) {
  return (
    <div className="chip-group" role="group" aria-label={name}>
      <span className="chip-group-label">{name}</span>
      {map(options, (option) => {
        const active = includes(selected, option);
        return (
          <button
            key={option}
            type="button"
            className={active ? 'chip chip-active' : 'chip'}
            aria-pressed={active}
            onClick={() => onChange(active ? without(selected, option) : [...selected, option])}
          >
            {label(option)}
          </button>
        );
      })}
    </div>
  );
}

export interface FiltersProps {
  search: string;
  verdict: Verdict[];
  risk: RiskLevel[];
  violationsOnly: boolean;
  onSearchChange: (value: string) => void;
  onVerdictChange: (value: Verdict[]) => void;
  onRiskChange: (value: RiskLevel[]) => void;
  onViolationsOnlyChange: (value: boolean) => void;
  onClear: () => void;
}

export function Filters(props: FiltersProps) {
  const hasFilters = !isEmpty(props.search) || !isEmpty(props.verdict) || !isEmpty(props.risk) || props.violationsOnly;
  return (
    <div className="filters">
      <input
        type="search"
        className="search"
        placeholder="Search apps by domain"
        aria-label="Search apps"
        maxLength={200}
        value={props.search}
        onChange={(event) => props.onSearchChange(event.target.value)}
      />
      <ChipGroup name="Risk" options={RISK_LEVELS} selected={props.risk} onChange={props.onRiskChange} />
      <ChipGroup name="Verdict" options={VERDICTS} selected={props.verdict} onChange={props.onVerdictChange} />
      <button
        type="button"
        className={props.violationsOnly ? 'chip chip-active chip-danger' : 'chip'}
        aria-pressed={props.violationsOnly}
        onClick={() => props.onViolationsOnlyChange(!props.violationsOnly)}
      >
        Used after block
      </button>
      {hasFilters && (
        <button type="button" className="link-button" onClick={props.onClear}>
          Clear filters
        </button>
      )}
    </div>
  );
}
