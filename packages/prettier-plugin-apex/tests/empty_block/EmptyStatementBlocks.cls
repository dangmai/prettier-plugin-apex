class EmptyStatementBlocks {
  static {
  }

  {
  }

  Integer prop {
    get {
    }
    set {
    }
  }

  interface EmptyInner {
  }

  interface DocumentedInner {
    // Reserved for future methods.
  }

  enum EmptyEnum {
  }

  void loops(List<Integer> items) {
    while (true) {
    }
    do {
    } while (true);
    for (Integer i : items) {
    }
    for (Integer i = 0; i < 5; i++) {
      // Intentionally empty.
    }
  }

  void tryCatch() {
    try {
    } catch (DmlException e) {
    } catch (Exception e) {
    }
    try {
    } catch (Exception e) {
    } finally {
    }
    try {
      doWork();
    } catch (Exception e) {
      // Swallow on purpose.
    }
  }

  void branches(Integer i) {
    if (i == 1) {
    } else if (i == 2) {
    } else {
    }
    switch on i {
      when 1 {
      }
      when else {
      }
    }
  }
}
