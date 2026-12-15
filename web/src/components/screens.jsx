import homePhone from '../assets/home-phone.webp';
import homeWide from '../assets/home-wide.webp';
import jobsPhone from '../assets/jobs-phone.webp';

// Real pictures of the app with sample data. Retake them when the screens change.

export const Browser = () => (
  <div class="browser">
    <img src={homeWide} width="1280" height="800" alt="The Garage Saathi home screen with today’s billing, a 14-day chart and recent bills" />
  </div>
);

const PHONES = {
  home: [homePhone, 'Home on a phone, with shortcuts and the money billed and collected'],
  jobs: [jobsPhone, 'The job list on a phone, with the status of each vehicle'],
};

export const Phone = ({ show }) => (
  <div class="handset"><img src={PHONES[show][0]} width="390" height="800" alt={PHONES[show][1]} /></div>
);
