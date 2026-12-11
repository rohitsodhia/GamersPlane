from tests.parallel_runner import shard_files


def test_shards_keep_cases_from_each_file_together():
    nodes = [
        "tests/large.py::test_one[a]",
        "tests/large.py::test_one[b]",
        "tests/large.py::test_two",
        "tests/small.py::test_one",
        "tests/other.py::test_one",
    ]
    shards, totals = shard_files(nodes, 2)

    assert sorted(name for shard in shards for name in shard) == [
        "tests/large.py",
        "tests/other.py",
        "tests/small.py",
    ]
    assert sorted(totals) == [2, 3]


def test_sharding_is_deterministic_for_equal_size_files():
    nodes = ["tests/z.py::test_a", "tests/a.py::test_b"]
    assert shard_files(nodes, 2) == shard_files(list(reversed(nodes)), 2)
