import { map } from 'lodash-es';

export interface TenantPickerProps {
  tenants: string[];
  tenant: string;
  onChange: (tenant: string) => void;
}

/** Stands in for the signed-in user's organization switcher. */
export function TenantPicker({ tenants, tenant, onChange }: TenantPickerProps) {
  return (
    <label className="tenant-picker">
      <span className="muted">Tenant</span>
      <select value={tenant} onChange={(event) => onChange(event.target.value)}>
        {map(tenants, (id) => (
          <option key={id} value={id}>
            {id}
          </option>
        ))}
      </select>
    </label>
  );
}
