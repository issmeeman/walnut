export const PULSE_CHOICES = [
  { id: "dead", label: "Dead", score: 10 },
  { id: "slow", label: "Slow", score: 30 },
  { id: "okay", label: "Okay", score: 45 },
  { id: "busy", label: "Busy", score: 68 },
  { id: "slammed", label: "Slammed", score: 90 },
];

export function pulseChoice(id) {
  return PULSE_CHOICES.find((choice) => choice.id === id) || null;
}
