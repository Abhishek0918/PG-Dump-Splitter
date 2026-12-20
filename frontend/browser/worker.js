import { loadPyodide } from "./pyodide.mjs";

let py;
self.onmessage = async ({data}) => {
  try {
    if (data === "init") {
      const base = new URL("./", self.location.href);
      py = await loadPyodide({indexURL: base.href});
      const res = await fetch(new URL("engine.zip", base));
      if (!res.ok) throw Error();
      py.unpackArchive(await res.arrayBuffer(), "zip");
      py.runPython("import split");
      postMessage({ready:true});
    } else {
      py.FS.writeFile("input.sql", new Uint8Array(await data.file.arrayBuffer()));
      const result = JSON.parse(py.runPython("split.process()"));

      result.plan = JSON.parse(result.restore["restore/restore_manifest.json"]);
      const zip = py.FS.readFile("split.zip");
      py.FS.unlink("split.zip");
      postMessage({result,zip}, [zip.buffer]);
    }
  } catch {
    postMessage({error:data === "init" ? "Could not load the browser engine. Check your connection and retry." :
      "Processing failed. Check that this is complete plain UTF-8 PostgreSQL SQL and that your device has enough memory."});
  }
};
