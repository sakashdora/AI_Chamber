export interface TrialAccountPreset {
  roleLabel: string;
  username: string;
  password: string;
  summary: string;
}

export const TRIAL_ACCOUNTS: readonly TrialAccountPreset[] = [
  {
    roleLabel: 'Administrator',
    username: 'admin',
    password: 'admin123',
    summary: 'Full access · E-Stop reset, hardware mode, stage targets & controls',
  },
  {
    roleLabel: 'Operator',
    username: 'operator',
    password: 'operator123',
    summary: 'Chamber controls, scenarios, nutrient dosing & alert handling',
  },
];
