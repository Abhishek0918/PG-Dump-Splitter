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
    } else if (data.file) {
      py.FS.writeFile("input.sql", new Uint8Array(await data.file.arrayBuffer()));
      const result = py.runPython("split.process()");
      const zip = py.FS.readFile("split.zip");
      py.FS.unlink("split.zip");
      postMessage({result:JSON.parse(result), zip}, [zip.buffer]);
    } else {
      // Only an object index can be requested. SQL never enters the interpreter.
      py.globals.set("selection", data.index);
      postMessage({preview:py.runPython("split.preview(selection)"), index:data.index});
    }
  } catch (error) {
    postMessage({error:data === "init" ? "Could not load the browser engine. Check your connection and retry." :
      "Processing failed. Check that this is complete, plain UTF-8 PostgreSQL SQL and that your device has enough memory."});
  }
};
