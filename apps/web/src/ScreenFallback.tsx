/** Calm stand-in while a screen that is not on the map is still loading. No motion. */
export function ScreenFallback() {
  return (
    <p className="screen-fallback" role="status">
      Загрузка…
    </p>
  );
}
