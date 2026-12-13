import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import App from "./App";
import { bootActiveDb, onActiveDbChange } from "./lib/accounts";
import "./styles.css";

// Account-separate (2026-12-13): open the database used last time before
// the first paint, and re-mount the whole app whenever the account (and so
// the database) changes, so no screen keeps the previous account's records.
bootActiveDb();
function Root() {
  const [dbName, setDbName] = useState(bootActiveDb());
  useEffect(() => onActiveDbChange(setDbName), []);
  return <App key={dbName} />;
}

render(<Root />, document.getElementById("root")!);
