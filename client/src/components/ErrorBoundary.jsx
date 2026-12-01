import { Component } from 'react';
import ErrorPage from '../pages/ErrorPage';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error',
    };
  }

  componentDidCatch(error, info) {
    console.error('[App ErrorBoundary]', error, info);
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <ErrorPage
          code="500"
          title="Unexpected Application Error"
          message="Something went wrong while displaying this view. No wallet funds were affected."
          details={this.state.errorMessage}
          onRetry={this.handleReset}
        />
      );
    }
    return this.props.children;
  }
}
