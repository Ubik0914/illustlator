import type { Hsv } from '@/util/color';

export interface PickerProps {
  color: Hsv;
  setColor: (color: Hsv) => void;
}
