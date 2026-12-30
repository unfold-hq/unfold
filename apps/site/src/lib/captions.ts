export interface Caption {
  start: number;
  end: number;
  text: string;
}

function moment(seconds: number): string {
  const milliseconds = Math.round(seconds * 1000);
  const part = (value: number, width: number) => String(value).padStart(width, '0');
  return `${part(Math.floor(milliseconds / 60_000), 2)}:${part(Math.floor(milliseconds / 1000) % 60, 2)}.${part(milliseconds % 1000, 3)}`;
}

/** The WebVTT file that shows each caption from its start to its end. */
export function webVtt(captions: readonly Caption[]): string {
  const cues = captions.map(
    ({ start, end, text }) => `${moment(start)} --> ${moment(end)}\n${text}\n`,
  );
  return ['WEBVTT\n', ...cues].join('\n');
}
