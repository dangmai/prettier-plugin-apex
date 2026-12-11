class EmptyDeclarations {
  EmptyDeclarations() {}

  void execute() {
  }

  class SomeException extends Exception {}

  class DocumentedException extends Exception {
    // Reserved for invalid input.
  }

  void finish() {
    /* Nothing to clean up. */
  }
}
