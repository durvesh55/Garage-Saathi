import homePhone from '../assets/home-phone.webp';
import homePhoneDark from '../assets/home-phone-dark.webp';
import homeWide from '../assets/home-wide.webp';
import homeWideDark from '../assets/home-wide-dark.webp';
import jobsPhone from '../assets/jobs-phone.webp';
import jobsPhoneDark from '../assets/jobs-phone-dark.webp';
import { useTheme } from '../lib/theme.js';

// Real pictures of the app with sample data, in both colour schemes.
// Retake them with the steps in the README when the screens change.

export function Browser() {
  const [theme] = useTheme();
  return (
    <div class="browser">
      <img
        src={theme === 'dark' ? homeWideDark : homeWide} width="1280" height="800"
        alt="The Garage Saathi home screen with the vehicles in the garage, service due, unpaid bills and shortcuts to every section"
      />
    </div>
  );
}

// light picture, dark picture, description
const PHONES = {
  home: [homePhone, homePhoneDark, 'Home on a phone, with the vehicles in the garage and shortcuts'],
  jobs: [jobsPhone, jobsPhoneDark, 'The job list on a phone, with the status of each vehicle'],
};

export function Phone({ show }) {
  const [theme] = useTheme();
  const [light, dark, alt] = PHONES[show];
  return <div class="handset"><img src={theme === 'dark' ? dark : light} width="390" height="800" alt={alt} /></div>;
}
