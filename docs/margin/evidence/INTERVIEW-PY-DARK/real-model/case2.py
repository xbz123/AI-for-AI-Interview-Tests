def find_second_largest(nums):
    first = None
    second = None

    for num in nums:
        if first is None or num > first:
            second = first
            first = num
        elif num < first and (second is None or num > second):
            second = num

    return second


assert find_second_largest([3, 1, 4, 1, 5, 9, 2]) == 5
assert find_second_largest([-10, -3, -20, -3]) == -10
assert find_second_largest([7, 7, 7]) is None
print("case2 assertions passed")
