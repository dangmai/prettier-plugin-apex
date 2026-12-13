public class NullCoalescingUpstream {
  void parens() {
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/nullish-coalescing/nullish-coalesing-operator.js (B21 ?? in ternary consequent)
    x = foo ? bar ?? foo : baz;
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/nullish-coalescing/nullish-coalesing-operator.js (B21 right-nested ??)
    x = foo ?? (bar ?? baz);
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/nullish-coalescing/nullish-coalesing-operator.js (B21 left-nested ??)
    x = (foo ?? bar) ?? baz;
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/nullish-coalescing/nullish-coalesing-operator.js (B21 ?? inside ||)
    x = (foo ?? baz) || baz;
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/nullish-coalescing/nullish-coalesing-operator.js (B21 ?? as ternary test)
    x = (foo ?? bar) ? a : b;
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/nullish-coalescing/nullish-coalesing-operator.js (B21 ?? in ternary alternate)
    x = a ? b : (foo ?? bar);
  }

  void layouts() {
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/test.js (B3 single ??, left operand breaks)
    List<String> x8 =
      call(
        firstItemWithAVeryLongNameThatKeepsGoing,
        firstItemWithAVeryLongNameThatKeepsGoing
      ) ?? new List<String>();

    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/inline-object-array.js (B6 non-empty initializer right operand)
    this.steps = steps ?? new List<String>{ 'mock-module', '/nux/mock-module' };
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/inline-object-array.js (B6 non-empty initializer right operand, breaks)
    this.steps = steps ?? new List<String>{
      'mock-module',
      '/nux/mock-module',
      'another-mock-module'
    };
    // prettier: https://github.com/prettier/prettier/blob/f283d7f33a8bfc1e1812e3d70a4192d3c33715dc/tests/format/js/binary-expression/inline-object-array.js (B6 with ||)
    this.enabled =
      isEnabled ||
      new Set<String>{ 'mock-module', '/nux/mock-module', 'another' }.contains(
        name
      );

    // apex-specific (?? chain breaks)
    String resolvedName =
      preferredDisplayName ??
      accountRecord.Name ??
      contactRecord.LastName ??
      defaultDisplayName;
  }

  void initializerInAssignment() {
    // apex-specific (short type head, fits on one line)
    List<String> names = existingNames ?? new List<String>{ 'Alpha', 'Beta' };
    // apex-specific (short type head fits, initializer breaks)
    List<String> names = existingNames ?? new List<String>{
      'Alpha',
      'Beta',
      'Gamma',
      'Delta',
      'Epsilon',
      'Zeta'
    };
    // apex-specific (Map with short type head fits, initializer breaks)
    Map<String, String> labels = cachedLabels ?? new Map<String, String>{
      'Account' => 'Customer',
      'Contact' => 'Person'
    };
    // apex-specific (long type head does not fit after ??)
    Map<String, List<Schema.SObjectField>> fieldsByObjectName =
      cachedFieldsByObjectName ?? new Map<String, List<Schema.SObjectField>>{
        'Account' => new List<Schema.SObjectField>{
          Account.Name,
          Account.Industry
        }
      };
    // apex-specific (type head does not fit even on the continuation line)
    Map<String, List<Schema.SObjectField>> fieldsByObjectName =
      cachedFieldsByObjectNameForTheCurrentUser ??
        new Map<String, List<Schema.SObjectField>>{
          'Account' => new List<Schema.SObjectField>{ Account.Name }
        };
    // apex-specific (long type head does not fit after ??, plain assignment)
    fieldsByObjectName = cachedFieldsByObjectName ??
      new Map<String, List<Schema.SObjectField>>{
        'Contact' => new List<Schema.SObjectField>{ Contact.LastName }
      };
  }

  List<String> initializerInReturnShort() {
    // apex-specific (return, short type head)
    return (
      existingNames ?? new List<String>{
        'Alpha',
        'Beta',
        'Gamma',
        'Delta',
        'Epsilon',
        'Zeta',
        'Eta'
      }
    );
  }

  Map<String, List<Schema.SObjectField>> initializerInReturnLong() {
    // apex-specific (return, long type head)
    return (
      cachedFieldsByObjectName ?? new Map<String, List<Schema.SObjectField>>{
        'Account' => new List<Schema.SObjectField>{ Account.Name }
      }
    );
  }

  void initializerInArguments() {
    // apex-specific (method argument, short type head, fits)
    processNames(existingNames ?? new List<String>{ 'Alpha', 'Beta' });
    // apex-specific (sole method argument, short type head)
    processNames(
      existingNames ?? new List<String>{
        'Alpha',
        'Beta',
        'Gamma',
        'Delta',
        'Epsilon',
        'Zeta'
      }
    );
    // apex-specific (last method argument, long type head)
    registerFields(
      objectName,
      cachedFieldsByObjectName ?? new Map<String, List<Schema.SObjectField>>{
        'Account' => new List<Schema.SObjectField>{ Account.Name }
      }
    );
    // apex-specific (last method argument, type head does not fit)
    registerFields(
      objectName,
      cachedFieldsByObjectNameForTheCurrentUser ??
        new Map<String, List<Schema.SObjectField>>{
          'Account' => new List<Schema.SObjectField>{ Account.Name }
        }
    );
  }

  void initializerInIfCondition() {
    // apex-specific (if condition, short type head)
    if (
      (
        selectedIds ?? new Set<Id>{
          defaultAccountId,
          fallbackAccountId,
          anotherFallbackAccountId
        }
      ).contains(recordId)
    ) {
      doThings();
    }
    // apex-specific (if condition, long type head)
    if (
      (
        fieldsByObjectName ?? new Map<String, List<Schema.SObjectField>>{
          'Account' => new List<Schema.SObjectField>()
        }
      ).containsKey(objectName)
    ) {
      doThings();
    }
    // apex-specific (if condition, type head does not fit)
    if (
      (
        cachedFieldsByObjectNameForTheCurrentUser ??
          new Map<String, List<Schema.SObjectField>>{
            'Account' => new List<Schema.SObjectField>()
          }
      ).containsKey(objectName)
    ) {
      doThings();
    }
    // apex-specific (if condition, ?? as operand of ==)
    if (
      (
        enabledFeatures ?? new Set<String>{
          'FeatureOne',
          'FeatureTwo',
          'FeatureThree'
        }
      ).size() == 0
    ) {
      doThings();
    }
  }
}
