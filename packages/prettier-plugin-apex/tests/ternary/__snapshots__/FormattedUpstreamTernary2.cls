public class UpstreamTernary {
    void ternaries() {
        // prettier: tests/format/js/ternaries/test.js (D1 fits)
        Object obj0 = conditionIsTruthy ? shortThing : otherShortThing;

        // prettier: tests/format/js/ternaries/nested.js (D2 alternate chain)
        Object value = condition1
            ? value1
            : condition2
              ? value2
              : condition3
                ? value3
                : value4;

        // prettier: tests/format/js/ternaries/nested.js (D3 alternate chain with binary test)
        String paymentMessage =
            state == 'success'
                ? 'Payment completed successfully'
                : state == 'processing'
                  ? 'Payment processing'
                  : state == 'invalid_cvc'
                    ? 'There was an issue with your CVC number'
                    : state == 'invalid_expiry'
                      ? 'Expiry must be sometime in the past.'
                      : 'There was an issue with the payment.  Please contact support.';

        // prettier: tests/format/js/ternaries/nested.js (D4 alternate chain with comments)
        Integer paymentMessage2 =
            state == 'success'
                ? 1 //'Payment completed successfully'
                : state == 'processing'
                  ? 2 //'Payment processing'
                  : state == 'invalid_cvc'
                    ? 3 //'There was an issue with your CVC number'
                    : true //state == 'invalid_expiry'
                      ? 4 //'Expiry must be sometime in the past.'
                      : 5; // 'There was an issue with the payment.  Please contact support.'

        // prettier: tests/format/js/ternaries/nested.js (D5 fizzbuzz)
        String message =
            Math.mod(i, 3) == 0 && Math.mod(i, 5) == 0
                ? 'fizzbuzz'
                : Math.mod(i, 3) == 0
                  ? 'fizz'
                  : Math.mod(i, 5) == 0
                    ? 'buzz'
                    : String.valueOf(i);

        // prettier: tests/format/js/ternaries/nested.js (D6 consequent-nested ternaries)
        Object result =
            children != null && !isEmptyChildren(children)
                ? children
                : props.match
                  ? component
                      ? React.createElement(component, props)
                      : render
                        ? render(props)
                        : null
                  : null;

        // prettier: tests/format/js/ternaries/parenthesis.js (D7 nested consequent, flat)
        s = debug
            ? this.state.isVisible
                ? 'partially visible'
                : 'hidden'
            : null;
        // prettier: tests/format/js/ternaries/parenthesis.js (D7 nested consequent, broken)
        s = debug
            ? this.state.isVisible && somethingComplex
                ? 'partially visible'
                : 'hidden'
            : null;

        // prettier: tests/format/js/ternaries/indent.js (D8 long nested alternates)
        x = aaaaaaaaaaaaaaa
            ? bbbbbbbbbbbbbbbbbb
            : ccccccccccccccc
              ? ddddddddddddddd
              : eeeeeeeeeeeeeee
                ? fffffffffffffff
                : gggggggggggggggg;

        // prettier: tests/format/js/ternaries/nested-in-condition.js (D9 ternary as test)
        Boolean value = (
            bifornCringerMoshedPerplexSawder
                ? askTrovenaBeenaDependsRowans
                : glimseGlyphsHazardNoopsTieTie
        )
            ? true
                ? true
                : false
            : true
              ? true
              : false;

        // prettier: tests/format/js/ternaries/nested-in-condition.js (D10 ternary-in-test with binary inner test)
        myVar = (
            myNumber / 10 >= 2 && (myNumber / 100 < 10 || myNumber / 100 >= 20)
                ? kochabCooieGameOnOboleUnweave
                : annularCooeedSplicesWalksWayWay
        )
            ? anodyneCondosMalateOverateRetinol
            : averredBathersBoxroomBuggyNurl;

        // prettier: tests/format/js/ternaries/indent-after-paren.js (D11 ternary as index object)
        foo7 = (
            coooooooooooooooooooooooooooooooooooooooooooooooooooond
                ? baaaaaaaaaaaaaaaaaaaaar
                : baaaaaaaaaaaaaaaaaaaaaz
        )[Fooooooooooo];
        // prettier: tests/format/js/ternaries/indent-after-paren.js (D11 short ternary as index object)
        foo8 = (condition ? firstValue : secondValue)[SomeType];
        // prettier: tests/format/js/ternaries/indent-after-paren.js (D11 ternary as member object)
        foo13 = (
            coooooooooooooooooooooooooooooooooooooooooooooooooooond
                ? baaaaaaaaaaaaaaaaaaaaar
                : baaaaaaaaaaaaaaaaaaaaaz
        ).Fooooooooooo.Fooooooooooo;

        // prettier: tests/format/js/conditional-expression/new-expression.js (D12 ternary as new argument)
        TestConsole testConsole = new TestConsole(
            config.useStderr ? process.stderr : process.stdout
        );
        // prettier: tests/format/js/ternaries/func-call.js (D12 ternary with binary test as last argument)
        fn(
            bifornCringerMoshedPerplexSawder,
            askTrovenaBeenaDependsRowans,
            glimseGlyphsHazardNoopsTieTie == averredBathersBoxroomBuggyNurl &&
                anodyneCondosMalateOverateRetinol
                ? annularCooeedSplicesWalksWayWay
                : kochabCooieGameOnOboleUnweave
        );

        // prettier: tests/format/js/member-expression/conditional.js (D13 ternary as member object under assignment)
        x = (
            valid
                ? helper.responseBody(this.currentUser)
                : helper.responseBody(this.defaultUser)
        ).prop;
    }

    Object returnIndexed() {
        // prettier: tests/format/js/ternaries/indent-after-paren.js (D11 return of indexed ternary)
        return (
            coooooooooooooooooooooooooooooooooooooooooooooooooooond
                ? baaaaaaaaaaaaaaaaaaaaar
                : baaaaaaaaaaaaaaaaaaaaaz
        )[Fooooooooooo];
    }
}
