"""Convert Silent-Face-Anti-Spoofing's MiniFASNetV2 checkpoint to one self-contained ONNX file.

No PyTorch needed: the checkpoint is read with an unpickler that only allows
tensors, and the network (src/model_lib/MiniFASNet.py upstream) is written out
layer by layer.

    uv run --with onnx --with numpy model_prep/convert_minifasnet.py \
        2.7_80x80_MiniFASNetV2.pth FaceAuthApp/assets/models/minifasnet_v2.onnx
"""

import hashlib
import pickle
import sys
from collections import OrderedDict

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

SOURCE_SHA256 = "a5eb02e1843f19b5386b953cc4c9f011c3f985d0ee2bb9819eea9a142099bec0"
DTYPES = {"FloatStorage": np.dtype("<f4"), "LongStorage": np.dtype("<i8")}


class TensorOnlyUnpickler(pickle.Unpickler):
    """Reads PyTorch's pre-1.6 file format and refuses every other class."""

    def __init__(self, file):
        super().__init__(file)
        self.storages = {}

    def find_class(self, module, name):
        if (module, name) == ("collections", "OrderedDict"):
            return OrderedDict
        if (module, name) == ("torch._utils", "_rebuild_tensor_v2"):
            return lambda storage, offset, size, stride, *_: (storage, offset, size, stride)
        if module == "torch" and name in DTYPES:
            return name
        raise pickle.UnpicklingError(f"blocked: {module}.{name}")

    def persistent_load(self, pid):
        _, kind, key, _, count, *_ = pid
        return self.storages.setdefault(key, {"dtype": DTYPES[kind], "count": count})


def load_checkpoint(path):
    with open(path, "rb") as f:
        if hashlib.sha256(f.read()).hexdigest() != SOURCE_SHA256:
            sys.exit("Checkpoint hash does not match the one in MODELS.md")
        f.seek(0)
        for _ in range(3):  # magic number, protocol version, system info
            TensorOnlyUnpickler(f).load()
        unpickler = TensorOnlyUnpickler(f)
        state = unpickler.load()
        for key in TensorOnlyUnpickler(f).load():
            storage = unpickler.storages[key]
            count = int.from_bytes(f.read(8), "little")
            assert count == storage["count"]
            raw = f.read(count * storage["dtype"].itemsize)
            storage["data"] = np.frombuffer(raw, storage["dtype"])
    tensors = {}
    for name, (storage, offset, size, stride) in state.items():
        count = int(np.prod(size))
        array = storage["data"][offset : offset + count].reshape(size)
        expected = tuple(int(np.prod(size[i + 1 :])) for i in range(len(size)))
        assert tuple(stride) == expected, f"{name} is not stored contiguously"
        tensors[name.removeprefix("module.")] = array
    return tensors


class Graph:
    def __init__(self, tensors):
        self.tensors, self.nodes, self.weights, self.used = tensors, [], [], set()

    def weight(self, name, shape=None):
        array = self.tensors[name]
        self.used.add(name)
        self.weights.append(numpy_helper.from_array(array.reshape(shape or array.shape), name))
        return name

    def add(self, op, inputs, **attributes):
        out = f"{op.lower()}_{len(self.nodes)}"
        self.nodes.append(helper.make_node(op, inputs, [out], **attributes))
        return out

    def conv(self, x, name, stride=1, pad=0, prelu=True):
        kernel = self.tensors[f"{name}.conv.weight"]
        depthwise = kernel.shape[1] == 1
        x = self.add("Conv", [x, self.weight(f"{name}.conv.weight")],
                     kernel_shape=kernel.shape[2:], strides=[stride] * 2, pads=[pad] * 4,
                     group=kernel.shape[0] if depthwise else 1)
        x = self.batch_norm(x, f"{name}.bn")
        if prelu:
            x = self.add("PRelu", [x, self.weight(f"{name}.prelu.weight", (-1, 1, 1))])
        return x

    def batch_norm(self, x, name):
        parts = ("weight", "bias", "running_mean", "running_var")
        self.used.add(f"{name}.num_batches_tracked")
        return self.add("BatchNormalization", [x, *(self.weight(f"{name}.{p}") for p in parts)], epsilon=1e-5)

    def depth_wise(self, x, name, stride=1, residual=True):
        y = self.conv(x, f"{name}.conv")
        y = self.conv(y, f"{name}.conv_dw", stride=stride, pad=1)
        y = self.conv(y, f"{name}.project", prelu=False)
        return self.add("Add", [x, y]) if residual else y


def build(tensors):
    g = Graph(tensors)
    x = g.conv("input", "conv1", stride=2, pad=1)
    x = g.conv(x, "conv2_dw", pad=1)
    for down, blocks, count in (("conv_23", "conv_3", 4), ("conv_34", "conv_4", 6), ("conv_45", "conv_5", 2)):
        x = g.depth_wise(x, down, stride=2, residual=False)
        for i in range(count):
            x = g.depth_wise(x, f"{blocks}.model.{i}")
    x = g.conv(x, "conv_6_sep")
    x = g.conv(x, "conv_6_dw", prelu=False)
    x = g.add("Flatten", [x])
    x = g.add("Gemm", [x, g.weight("linear.weight")], transB=1)
    x = g.batch_norm(x, "bn")
    x = g.add("Gemm", [x, g.weight("prob.weight")], transB=1)
    g.nodes.append(helper.make_node("Softmax", [x], ["output"], axis=1))
    # The Fourier branch ("FTGenerator") is used in training only.
    unused = {n for n in set(tensors) - g.used if not n.startswith("FTGenerator")}
    assert not unused, f"weights not used: {sorted(unused)}"
    graph = helper.make_graph(
        g.nodes, "MiniFASNetV2",
        [helper.make_tensor_value_info("input", TensorProto.FLOAT, [1, 3, 80, 80])],
        [helper.make_tensor_value_info("output", TensorProto.FLOAT, [1, 3])], g.weights)
    model = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 13)], producer_name="faceauth")
    model.ir_version = 8
    onnx.checker.check_model(model, full_check=True)
    return model


if __name__ == "__main__":
    source, target = sys.argv[1:]
    onnx.save(build(load_checkpoint(source)), target)
    with open(target, "rb") as f:
        print(hashlib.sha256(f.read()).hexdigest(), target)
