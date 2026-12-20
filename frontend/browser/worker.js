import { loadPyodide } from "./pyodide.mjs";

let py;
self.sendField = (key, text, path) => {
  if (key === "complete") return postMessage({complete:true});
  if (key === "source") return postMessage({key:"files", value:{[path]:text}});
  const value = JSON.parse(text);
  if (key === "restore") postMessage({key:"plan", value:JSON.parse(value["restore/restore_manifest.json"])});
  postMessage({key,value});
};

self.onmessage = async ({data}) => {
  try {
    if (data === "init") {
      const base = new URL("./", self.location.href);
      py = await loadPyodide({indexURL: base.href});
      const res = await fetch(new URL("engine.zip?v=2", base));
      if (!res.ok) throw Error();
      py.unpackArchive(await res.arrayBuffer(), "zip");
      py.runPython("import split");
      postMessage({ready:true});
    } else {
      const bytes = new Uint8Array(await data.file.arrayBuffer());
      if (bytes.includes(0) || (bytes[0] === 31 && bytes[1] === 139) ||
          new TextDecoder().decode(bytes.subarray(0,5)) === "PGDMP") throw Error();
      py.FS.writeFile("input.sql", bytes);
      py.runPython("split.process()");
      const zip = py.FS.readFile("split.zip");
      postMessage({zip}, [zip.buffer]);
    }
  } catch {
    postMessage({error:data === "init" ? "Could not load the browser engine. Check your connection and retry." :
      "Processing failed. Check that this is complete plain UTF-8 PostgreSQL SQL and that your device has enough memory."});
  } finally {
    if (py?.FS.analyzePath("split.zip").exists) py.FS.unlink("split.zip");
  }
};
