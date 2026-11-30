"use client";
export default function WorkspaceError({ reset }: { reset: () => void }) { return <div className="d-empty"><h2>This workspace view could not load.</h2><p>Your saved local records have not been changed.</p><button type="button" className="d-button d-button-dark" onClick={reset}>Try again</button></div>; }
