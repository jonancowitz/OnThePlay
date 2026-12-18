import pytest

from ontheplay.stats import cosine_similarity, population_stdev, wilson_interval


def test_wilson_half():
    ci = wilson_interval(10, 20)
    assert ci.point == 0.5
    assert ci.low == pytest.approx(0.2993, abs=1e-3)
    assert ci.high == pytest.approx(0.7007, abs=1e-3)


def test_wilson_large_sample_matches_reference():
    ci = wilson_interval(50, 100)
    assert (ci.low, ci.high) == pytest.approx((0.4038, 0.5962), abs=1e-3)


def test_wilson_edges_stay_in_unit_interval():
    zero = wilson_interval(0, 10)
    assert zero.low == 0.0 and zero.high == pytest.approx(0.2775, abs=1e-3)
    full = wilson_interval(10, 10)
    assert full.high == pytest.approx(1.0) and full.low == pytest.approx(0.7225, abs=1e-3)


def test_wilson_is_symmetric_and_narrows_with_n():
    a, b = wilson_interval(30, 100), wilson_interval(70, 100)
    assert a.low == pytest.approx(1 - b.high) and a.high == pytest.approx(1 - b.low)
    wide, narrow = wilson_interval(5, 10), wilson_interval(500, 1000)
    assert (wide.high - wide.low) > (narrow.high - narrow.low)


def test_wilson_empty_and_invalid():
    ci = wilson_interval(0, 0)
    assert (ci.low, ci.point, ci.high) == (None, None, None)
    with pytest.raises(ValueError):
        wilson_interval(5, 4)


def test_stdev_and_cosine():
    assert population_stdev([0.4]) is None
    assert population_stdev([0.4, 0.6]) == pytest.approx(0.1)
    assert cosine_similarity({"a": 1, "b": 1}, {"a": 1, "b": 1}) == pytest.approx(1.0)
    assert cosine_similarity({"a": 1}, {"b": 1}) == 0.0
    assert cosine_similarity({}, {"b": 1}) == 0.0
