"""Rebuild the small browser geometry from the pinned NeuroMorpho.Org cell."""

import argparse
import hashlib
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import Request, urlopen


MEDIA = Path(__file__).resolve().parents[1] / "dist" / "media"


def read_source(path, url):
    if path:
        return path.read_bytes()
    request = Request(url, headers={"User-Agent": "FocusLab public morphology exhibit (github.com/ccruoxi11-coder/focus-tracker)"})
    with urlopen(request, timeout=60) as response:
        return response.read()


def convert(source):
    nodes = []
    indices = {}
    for line in source.decode("utf-8").splitlines():
        fields = line.partition("#")[0].split()
        if not fields:
            continue
        number, kind, x, y, z, radius, parent = fields
        number, kind, parent = int(number), int(kind), int(parent)
        sample = list(map(float, (x, y, z, radius)))
        if number in indices or kind not in {1, 2, 3, 4}:
            raise ValueError("Unexpected SWC node or anatomical compartment.")
        if not all(map(math.isfinite, sample)) or sample[3] < 0:
            raise ValueError("Invalid SWC coordinate or radius.")
        if parent == -1 and nodes:
            raise ValueError("Unexpected additional root.")
        parent_index = -1 if parent == -1 else indices[parent]
        indices[number] = len(nodes)
        nodes.append([*sample, parent_index, kind])
    return nodes


def render_reference(source, destination):
    """Create an independent, unanimated front view using the BrainGlobe tools."""
    from brainrender.actors import Neuron as NeuronActor
    from morphapi.morphology.morphology import Neuron
    from neurom.core.morphology import iter_sections
    from PIL import Image
    from vedo import Sphere, Tube, merge
    from vtkmodules.util.numpy_support import vtk_to_numpy
    from vtkmodules.vtkRenderingCore import vtkRenderer, vtkRenderWindow, vtkWindowToImageFilter
    import vtkmodules.vtkRenderingOpenGL2  # Register the offscreen renderer.

    with TemporaryDirectory() as folder:
        swc = Path(folder) / "c91662.swc"
        swc.write_bytes(source)
        neuron = Neuron(data_file=swc, invert_dims=False, base_dir=folder)
        soma = neuron.points["soma"]
        components = [Sphere(pos=soma.coords, r=soma.radius)]
        # Draw each section once, including initial stems and the traced axon.
        for tree in neuron.morphology.neurites:
            for section in iter_sections(tree):
                coords = section.points[:, :3].tolist()
                if section.parent is None:
                    coords.insert(0, soma.coords.tolist())
                if len(coords) >= 2:
                    components.append(Tube(coords, r=1.4))
        actor = NeuronActor(merge(components), name="c91662", color="#23717b")
        display = vtkRenderer()
        display.SetBackground(.94, .96, .955)
        display.AddActor(actor.mesh.actor)
        camera = display.GetActiveCamera()
        camera.SetPosition(-75, 227, 1800)
        camera.SetFocalPoint(-75, 227, -100)
        camera.SetViewUp(0, 1, 0)
        camera.ParallelProjectionOn()
        camera.SetParallelScale(525)
        display.ResetCameraClippingRange()
        window = vtkRenderWindow()
        window.SetOffScreenRendering(1)
        window.SetSize(840, 1080)
        window.AddRenderer(display)
        try:
            window.Render()
            capture = vtkWindowToImageFilter()
            capture.SetInput(window)
            capture.SetInputBufferTypeToRGB()
            capture.ReadFrontBufferOff()
            capture.Update()
            pixels = vtk_to_numpy(capture.GetOutput().GetPointData().GetScalars())
            image = Image.fromarray(pixels.reshape(1080, 840, 3)[::-1])
            image.save(destination, "WEBP", quality=89, method=6)
        finally:
            window.Finalize()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--swc", type=Path, help="Local copy of the standardized file")
    parser.add_argument("--metadata", type=Path, help="Local copy of the API response")
    parser.add_argument("--reference", action="store_true", help="Also render the static anatomical plate (morphapi, brainrender, Pillow)")
    args = parser.parse_args()
    credit = json.loads((MEDIA / "neuron-source.json").read_text(encoding="utf-8"))
    metadata = json.loads(read_source(args.metadata, credit["metadata"]))
    if (metadata["neuron_name"], metadata["neuron_id"]) != ("c91662", 227):
        raise ValueError("Expected NeuroMorpho.Org reconstruction NMO_00227.")
    source = read_source(args.swc, credit["swc"])
    if hashlib.sha256(source).hexdigest() != credit["swcSha256"]:
        raise ValueError("Source has changed. Verify the reconstruction before updating the exhibit.")
    nodes = convert(source)
    exhibit = {"id": "NMO_00227", "units": "um", "nodes": nodes}
    (MEDIA / "neuron.json").write_bytes(json.dumps(exhibit, separators=(",", ":")).encode() + b"\n")
    if args.reference:
        render_reference(source, MEDIA / "neuron-reference.webp")
    print(f"Exported {len(nodes)} samples.")


if __name__ == "__main__":
    main()
